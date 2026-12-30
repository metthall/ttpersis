/** Terminal arayüzü: vim tuş tablosu, metin ekranı biçimleri ve bordro hücresinden puantaja yazma. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PuantajGirdi } from "@bordro/db/tipler";
import { ayCoz, ayinSonu, eslesir, gorunenKolonlar, gunEkle, kaymaAyarla, kurusNull, sade, tarihCoz } from "../../desktop/src/renderer/src/tui/bicimle";
import { elleMi, puantajYaz } from "../../desktop/src/renderer/src/tui/puantajYaz";
import { TUM_KISAYOLLAR, tustanModul } from "../../desktop/src/renderer/src/tui/vimTuslari";

const kaynak = readFileSync(new URL("../../desktop/src/renderer/src/moduller.ts", import.meta.url), "utf8");
const kayitli = new Set([...kaynak.matchAll(/\{ id: "(\w+)", baslik:/g)].map((m) => m[1]!).concat("db"));

describe("vim kısayolları", () => {
  it("tuşlar tekil, modüller kayıtlı ve tekrarsız", () => {
    const tuslar = TUM_KISAYOLLAR.map((k) => k.tus);
    const moduller = TUM_KISAYOLLAR.map((k) => k.modul);
    expect(new Set(tuslar).size).toBe(tuslar.length);
    expect(new Set(moduller).size).toBe(moduller.length);
    for (const m of moduller) expect(kayitli.has(m), m).toBe(true);
  });
  it("her kayıtlı modülün bir tuşu var", () => {
    const tuslu = new Set(TUM_KISAYOLLAR.map((k) => k.modul));
    expect([...kayitli].filter((m) => !tuslu.has(m))).toEqual([]);
  });
  it("g/Space ile ayrılmış tuşlar (g, t…) çakışmaz: 'g' ve boşluk modül tuşu değil", () => {
    expect(tustanModul("g")).toBeUndefined();
    expect(tustanModul(" ")).toBeUndefined();
    expect(tustanModul("b")).toBe("bordro");
  });
});

describe("terminal ekranı biçimleri", () => {
  it("sade Türkçe harfleri yumuşatır; arama sözcükleri hücrelere dağılabilir", () => {
    expect(sade("Ödeme İşlemi")).toBe("odeme islemi");
    expect(eslesir(["Deneme Personel 014", "Şişli"], "sisli 014")).toBe(true);
    expect(eslesir(["Deneme Personel 014"], "015")).toBe(false);
  });
  it("sütun kayması imleçteki sütunu görünür yapar, sabit sütunu tutar", () => {
    const gen = [10, 10, 10, 10, 10];
    expect(gorunenKolonlar(gen, 1, 0, 36)).toEqual([0, 1, 2]);
    const k = kaymaAyarla(gen, 1, 0, 36, 4);
    expect(gorunenKolonlar(gen, 1, k, 36)).toEqual([0, 3, 4]);
    expect(kaymaAyarla(gen, 1, k, 36, 1)).toBe(0);
  });
  it("tarih, ay ve tutar girişi çözülür", () => {
    expect(tarihCoz("05.12.2026", 2026)).toBe("2026-12-05");
    expect(tarihCoz("31.02.2026", 2026)).toBeNull();
    expect(ayCoz("12.2026")).toBe("2026-12");
    expect(kurusNull("1.250,50")).toBe(125050);
    expect(kurusNull("")).toBeNull();
    expect(gunEkle("2026-12-28", 7)).toBe("2027-01-04");
    expect(ayinSonu("2028-02")).toBe("2028-02-29");
  });
});

describe("bordro hücresinden puantaja yazma", () => {
  const p: PuantajGirdi = { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: { "EK ÖDEME": 10000 }, kesintiler: {} };
  const tekrarli = new Set(["o:EK ÖDEME"]);
  it("girilen değer elle sayılır, boşaltınca otomatiğe döner; özgün kayıt değişmez", () => {
    const y = puantajYaz(p, "gun", "28", tekrarli);
    expect([y.primGunu, y.primGunuElle, p.primGunu]).toEqual([28, true, 30]);
    expect(puantajYaz(y, "gun", "", tekrarli).primGunuElle).toBe(false);
    expect(puantajYaz(p, "fm1", "2,5", tekrarli).fm1Saat).toBe("2.5");
  });
  it("her ay tekrarlanan kalem, avans ve icra kendi elle bayrağını alır", () => {
    const o = puantajYaz(p, "o:EK ÖDEME", "1.500,25", tekrarli);
    expect([o.odemeler["EK ÖDEME"], o.elleTekrar]).toEqual([150025, ["o:EK ÖDEME"]]);
    expect(elleMi(o, "o:EK ÖDEME", tekrarli)).toBe(true);
    expect(puantajYaz(o, "o:EK ÖDEME", "", tekrarli).elleTekrar).toEqual([]);
    // çıkış ödemesi: boşaltmak da 0 yazmak da siler (otomatiğe dönmez)
    for (const t of ["", "0"]) {
      const c = puantajYaz({ ...p, odemeler: { "İHBAR TAZMİNATI": 100 } }, "o:İHBAR TAZMİNATI", t, tekrarli);
      expect([c.cikisElle, c.odemeler["İHBAR TAZMİNATI"]]).toEqual([true, 0]);
    }
    const k = puantajYaz(puantajYaz(p, "k:AVANS KESİNTİSİ", "500", tekrarli), "k:HACİZ KESİNTİSİ", "0", tekrarli);
    expect([k.avansElle, k.icraElle, k.besElle]).toEqual([true, true, undefined]);
  });
});
