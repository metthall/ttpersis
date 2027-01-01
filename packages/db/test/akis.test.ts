import { describe, expect, it } from "vitest";
import { akisCalistir, TETIKLER, type Akis } from "../src/otomasyon-hesap.js";
import {
  AKIS_SABLONLARI, akisiDenetle, ayarDegeri, beklemeSonu, doldur, DUGUMLER, eskiKuraliCevir, formulAlanlari, formulHesapla, gelenAlanlar, gerekenIzinler, kosulTutar, OLAYLAR, ogeleriBirlestir, safCalistir, satirTutar, siralama, sonrakiZaman, dugumCikislari,
  type AkisCizimi, type AkisDugum, type Oge,
} from "../src/akis/index.js";

const hesap = (f: string, o: Oge = {}) => formulHesapla(f, o, "2026-12-29");
const d = (tur: string, ayar: Record<string, unknown>, id = "x"): AkisDugum => ({ id, data: { tur, ayar } });
const calis = (tur: string, ayar: Record<string, unknown>, o: Oge[]) => { const h: string[] = []; return { c: safCalistir(d(tur, ayar), o, "2026-12-29", (_o, m) => h.push(m))!, h }; };

describe("formül", () => {
  it("2027 kıdem tavanı boş, 2026 tavanı korunur", () => {
    expect(hesap('KIDEM_TAVANI("2026-12")')).toBe("73729.87");
    expect(hesap('KIDEM_TAVANI("2027-01")')).toBeNull();
  });
  it("ondalık hesap tamdır, sayı ve metin program verisinden okunur", () => {
    expect(hesap("{a} + {b}", { a: "0.1", b: "0.2" })).toBe("0.3");
    expect(hesap("YUVARLA({u} / 30; 2)", { u: "28075.50" })).toBe("935.85");
    expect(hesap("YUVARLA(2,675; 2)")).toBe("2.68");
    expect(hesap('EĞER({yas} < 45; "BES"; "Yok")', { yas: 32 })).toBe("BES");
    expect(hesap("BÖL({a}; 0; 0)", { a: 5 })).toBe(0);
  });
  it("tarih işlevleri", () => {
    expect(hesap("GÜN_EKLE({t}; 50)", { t: "2026-12-01" })).toBe("2027-01-20");
    expect(hesap("AY_EKLE({t}; 2)", { t: "2026-12-31" })).toBe("2027-02-28");
    expect(hesap("GÜN_FARKI(BUGÜN(); {v})", { v: "2027-01-01" })).toBe(3);
    expect(hesap("DÖNEM(BUGÜN(); -1)")).toBe("2026-11");
    expect(hesap("AY_SONU({t})", { t: "2028-02-03" })).toBe("2028-02-29");
    expect(hesap("İŞ_GÜNÜ_MÜ({t})", { t: "2026-10-29" })).toBe("HAYIR");
  });
  it("hatalar anlaşılır; tırnak içindeki süslü parantez alan sayılmaz", () => {
    expect(() => hesap("{yok} + 1")).toThrow("{yok}");
    expect(() => hesap("{a} + 1", { a: null })).toThrow("BOŞSA");
    expect(() => hesap("{a} / 0", { a: 1 })).toThrow("Sıfıra bölme");
    expect(() => formulAlanlari("OLMAYAN(1)")).toThrow("fonksiyon yok");
    expect(formulAlanlari('BİRLEŞTİR("{x}"; {ad})')).toEqual(["ad"]);
  });
  it("metin doldurma: tarih ve TL biçimi; olmayan alan olduğu gibi kalır", () => {
    expect(doldur("{ad} {t} {u:TL} {yok}", { ad: "A", t: "2026-12-05", u: "1234567.5" })).toBe("A 05.12.2026 1.234.567,50 TL {yok}");
    expect(ayarDegeri("{t}", { t: "2026-12-05" })).toBe("2026-12-05");
  });
});

describe("koşul", () => {
  const t = (alan: string, op: any, deger: string, o: Oge) => satirTutar({ alan, op, deger }, o);
  it("sayı, tarih, metin, kod", () => {
    expect(t("u", ">", "28.000,50", { u: "28075.50" })).toBe(true);
    expect(t("u", "=", "3", { u: "3.00" })).toBe(true);
    expect(t("k", "=", "4", { k: "04" })).toBe(false);
    expect(t("t", "≥", "05.12.2026", { t: "2026-12-05" })).toBe(true);
    expect(t("d", "<", "2026-12", { d: "2026-11" })).toBe(true);
    expect(t("g", "=", "işçi", { g: "İŞÇİ" })).toBe(true);
    expect(t("k", "şunlardan biri", "03; 04", { k: "04" })).toBe(true);
    expect(t("a", ">", "{b}", { a: 5, b: 3 })).toBe(true);
    expect(t("a", ">", "abc", { a: 5 })).toBe(false);
    expect(t("a", "boş", "", {})).toBe(true);
  });
  it("boş koşul tutmaz, veya bağlacı", () => {
    expect(kosulTutar({ bagla: "ve", satirlar: [] }, {})).toBe(false);
    expect(kosulTutar({ bagla: "veya", satirlar: [{ alan: "a", op: "=", deger: "1" }, { alan: "a", op: "=", deger: "2" }] }, { a: 2 })).toBe(true);
  });
});

describe("saf adımlar", () => {
  const l: Oge[] = [{ _id: 1, sube: "A", tutar: "10.10", f: "X" }, { _id: 2, sube: "B", tutar: "5", f: "X" }, { _id: 3, sube: "A", tutar: "0.20", f: "X" }];
  it("grupla, sırala, tekille, sınırla, liste, dal", () => {
    expect(calis("ozetle", { grup: ["sube"], toplamlar: [{ alan: "tutar", islem: "toplam", ad: "t" }, { alan: "tutar", islem: "ortalama", ad: "o" }] }, l).c.cikis).toEqual([{ sube: "A", f: "X", kayitSayisi: 2, t: "10.3", o: "5.15" }, { sube: "B", tutar: "5", f: "X", kayitSayisi: 1, t: 5, o: 5 }]);
    expect(calis("sirala", { alan: "tutar", yon: "azalan" }, l).c.cikis!.map((x) => x._id)).toEqual([1, 2, 3]);
    expect(calis("tekille", { alanlar: ["sube"] }, l).c.cikis!.map((x) => x._id)).toEqual([1, 2]);
    expect(calis("liste", { satir: "{sube}: {tutar:TL}", enCok: 2 }, l).c.cikis![0]!.liste).toBe("A: 10,10 TL\nB: 5,00 TL\n… ve 1 kayıt daha");
    const c = calis("dal", { dallar: [{ ad: "A", kosullar: { bagla: "ve", satirlar: [{ alan: "sube", op: "=", deger: "A" }] } }] }, l).c;
    expect([c.d0!.length, c.diger!.length]).toEqual([2, 1]);
  });
  it("formül hatası yalnız o kaydı düşürür", () => {
    const r = calis("hesapla", { alanlar: [{ ad: "y", tip: "para", formul: "{tutar} * 2" }] }, [{ tutar: "1.005" }, { tutar: "x" }]);
    expect(r.c.cikis).toEqual([{ tutar: "1.005", y: "2.01" }]);
    expect(r.h).toHaveLength(1);
  });
  it("iki yoldan gelen aynı kayıt bir kez işlenir", () => expect(ogeleriBirlestir([[{ _id: 1, a: 1 }], [{ _id: 1, b: 2 }, { _id: 2 }], [{ x: 1 }], [{ x: 1 }]])).toEqual([{ _id: 1, a: 1, b: 2 }, { _id: 2 }, { x: 1 }, { x: 1 }]));
});

describe("zaman", () => {
  const z = (a: Record<string, unknown>, s: string) => sonrakiZaman(a, new Date(s))?.toISOString();
  it("günlük, haftalık, aylık, tatil", () => {
    expect(z({ siklik: "gunluk", saat: "09:00" }, "2026-12-29T05:59:00Z")).toBe("2026-12-29T06:00:00.000Z");
    expect(z({ siklik: "gunluk", saat: "09:00" }, "2026-12-29T06:00:00Z")).toBe("2026-12-30T06:00:00.000Z");
    expect(z({ siklik: "haftalik", gunler: [1], saat: "00:30" }, "2026-12-29T12:00:00Z")).toBe("2027-01-03T21:30:00.000Z");
    expect(z({ siklik: "aylik", ayGunu: "31", saat: "09:00" }, "2027-02-01T00:00:00Z")).toBe("2027-02-28T06:00:00.000Z");
    // 1 Ocak resmî tatil → 2 Ocak cumartesi
    expect(z({ siklik: "aylik", ayGunu: "1", saat: "09:00", tatil: "sonraki" }, "2026-12-29T00:00:00Z")).toBe("2027-01-02T06:00:00.000Z");
    expect(z({ siklik: "aylik", ayGunu: "1", saat: "09:00", tatil: "sonraki" }, "2027-01-01T12:00:00Z")).toBe("2027-01-02T06:00:00.000Z");
    expect(z({ siklik: "dakika", dakika: 15 }, "2026-12-29T06:01:00Z")).toBe("2026-12-29T06:15:00.000Z");
    expect(z({ siklik: "dakika", dakika: 1 }, "2026-12-29T06:01:00Z")).toBeUndefined();
  });
  it("bekle", () => {
    const s = new Date("2026-12-29T06:00:00Z");
    expect(beklemeSonu({ bicim: "sure", miktar: 50, birim: "gun" }, null, s).toISOString()).toBe("2027-02-17T06:00:00.000Z");
    // 30, 31 Aralık, (1 Ocak tatil) 2 Ocak
    expect(beklemeSonu({ bicim: "sure", miktar: 3, birim: "isGunu" }, null, s).toISOString()).toBe("2027-01-02T06:00:00.000Z");
    expect(beklemeSonu({ bicim: "tarih", fark: -3, saat: "09:00" }, "2027-01-10", s).toISOString()).toBe("2027-01-07T06:00:00.000Z");
    expect(beklemeSonu({ bicim: "tarih" }, "2020-01-01", s)).toBe(s);
    expect(() => beklemeSonu({ bicim: "tarih" }, "", s)).toThrow();
  });
});

describe("denetim", () => {
  it("bütün şablonlar yalnız seçim ister (şablon, kanal), başka sorunu yoktur", () => {
    for (const s of AKIS_SABLONLARI) expect(akisiDenetle(s.cizim).map((x) => x.mesaj).filter((m) => !/^(Şablon|Kanal) seçilmedi/.test(m)), s.kod).toEqual([]);
    expect(new Set(AKIS_SABLONLARI.map((s) => s.kod)).size).toBe(AKIS_SABLONLARI.length);
  });
  it("katalog tutarlı: kodlar tekil, her adımın yeri var", () => {
    expect(new Set(DUGUMLER.map((x) => x.kod)).size).toBe(DUGUMLER.length);
    for (const x of DUGUMLER) expect(new Set((x.alanlar ?? []).map((y) => y.ad)).size, x.kod).toBe((x.alanlar ?? []).length);
    for (const o of OLAYLAR) expect(new Set(o.alanlar.map((y) => y.ad)).size, o.kod).toBe(o.alanlar.length);
  });
  it("döngü, bağsız adım, gelmeyen alan ve kişisiz belge yakalanır", () => {
    const c = (nodes: AkisDugum[], bag: Array<[string, string, string?]>): AkisCizimi => ({ nodes, edges: bag.map(([source, target, h], i) => ({ id: `${i}`, source, target, sourceHandle: h ?? "cikis" })) });
    const t = d("olay", { olay: "kilit" }, "t");
    const m = (x: AkisCizimi) => akisiDenetle(x).map((y) => y.mesaj).join("|");
    expect(m(c([t, d("filtre", { kosullar: { bagla: "ve", satirlar: [{ alan: "yok", op: "dolu", deger: "" }] } }, "f")], [["t", "f"]]))).toContain("{yok}");
    expect(m(c([t, d("belge", { sablonId: 1 }, "b")], [["t", "b"]]))).toContain("personel ister");
    expect(m(c([t, d("birlestir", {}, "a"), d("birlestir", {}, "b")], [["t", "a"], ["a", "b"], ["b", "a"]]))).toContain("daire");
    expect(m(c([t, d("birlestir", {}, "a"), d("birlestir", {}, "b")], [["t", "a"]]))).toContain("bağlı değil");
    expect(m(c([], []))).toContain("tetikleyicisi yok");
  });
  it("yetki: onaylı adımın izni sahibinden istenmez", () => {
    const c: AkisCizimi = { nodes: [d("olay", { olay: "giris" }, "t"), d("belge", { sablonId: 1, onay: true }, "b"), d("izinler", {}, "i")], edges: [] };
    expect(gerekenIzinler(c).sort()).toEqual(["izin.oku", "personel.oku"]);
  });
  it("çıkışlar ayara göre değişir", () => {
    expect(dugumCikislari(d("gorev", { onay: false })).map((x) => x.kod)).toEqual(["cikis"]);
    expect(dugumCikislari(d("gorev", { onay: true })).map((x) => x.kod)).toEqual(["cikis", "red"]);
    expect(dugumCikislari({ id: "x", data: { tur: "sor", ayar: { secenekler: ["A", "B"], sureGun: 3 }, hata: { deneme: 0, bekleDk: 5, sonra: "dal" } } }).map((x) => x.kod)).toEqual(["s0", "s1", "sureDoldu", "hata"]);
  });
});

describe("eski kural dönüşümü eski motorla aynı eylemleri üretir", () => {
  const eylemler = (c: AkisCizimi, degerler: Record<string, string>) => {
    const sira = [...siralama(c)!.keys()], gelen = new Map<string, Oge[]>(), s: string[] = [];
    for (const id of sira) {
      const n = c.nodes.find((x) => x.id === id)!, og = n.data.tur === "olay" ? [{ ...degerler } as Oge] : gelen.get(id) ?? [];
      if (!og.length) continue;
      const cik = n.data.tur === "olay" ? { cikis: og } : safCalistir(n, og, "2026-12-29", () => {}) ?? (s.push(`${id}:${doldur(String(n.data.ayar.metin), og[0]!)}`), { cikis: og });
      for (const e of c.edges.filter((x) => x.source === id)) gelen.set(e.target, [...(gelen.get(e.target) ?? []), ...((cik as Record<string, Oge[]>)[e.sourceHandle ?? "cikis"] ?? [])]);
    }
    return s.sort();
  };
  it("her tetikleyici, her işleç, dolu ve boş değerlerle", () => {
    let n = 0;
    for (const [tetik, t] of Object.entries(TETIKLER)) for (const v of t.degiskenler) for (const op of ["=", "≠", ">", "≥", "<", "≤", "boş", "dolu"] as const) for (const bos of [false, true]) {
      const akis = { nodes: [{ id: "t", data: { tur: "tetik", tetik } }, { id: "k", data: { tur: "kosul", kosul: { degisken: v.ad, op, deger: v.ornek } } }, { id: "e", data: { tur: "eylem", eylem: { tur: "uyari", metin: `E {${v.ad}}` } } }, { id: "h", data: { tur: "eylem", eylem: { tur: "gorev", metin: "H", gun: 1 } } }],
        edges: [{ id: "1", source: "t", target: "k" }, { id: "2", source: "k", target: "e", sourceHandle: "evet" }, { id: "3", source: "k", target: "h", sourceHandle: "hayir" }] } as Akis;
      const deger = Object.fromEntries(t.degiskenler.map((x) => [x.ad, bos && x.ad === v.ad ? "" : x.ornek]));
      expect(eylemler(eskiKuraliCevir(akis), deger), `${tetik} ${v.ad} ${op} ${bos}`).toEqual(akisCalistir(akis, deger).eylemler.map((e) => `${e.dugumId}:${e.eylem.metin}`).sort());
      n++;
    }
    expect(n).toBeGreaterThan(500);
  });
  it("gelen alanlar olayın alanlarıdır", () => {
    const c = eskiKuraliCevir({ nodes: [{ id: "t", data: { tur: "tetik", tetik: "cikis" } }, { id: "e", data: { tur: "eylem", eylem: { tur: "finans", metin: "x", tutarDegiskeni: "kidemTutari" } } }], edges: [{ id: "1", source: "t", target: "e" }] });
    expect(gelenAlanlar(c, "e").some((a) => a.ad === "kidemTutari")).toBe(true);
    expect(akisiDenetle(c)).toEqual([]);
  });
});
