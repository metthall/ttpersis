/**
 * Faz 10 tam yıl doğrulaması: Zirve Excel'i (data/zirve-tam-yil.json, python/tools/zirve_fikstur.py ile) -> aktarım
 * (Ocak başlangıcı) -> her ay Zirve puantajı -> programın hesabı -> kişi-ay karşılaştırma. Dosya yoksa atlanır.
 * Yalnız oranlar basılır (kişisel veri yok).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  Veritabani, aktarimKarsilastir, aktarimUygula, ekle, zirveKarsilastir, zirvePuantajAktar,
  type ZirveKarsilastirmaVerisi, type ZirveOnizleme,
} from "../src/index.js";

const FIKSTUR = join(__dirname, "../../../data/zirve-tam-yil.json");

describe.skipIf(!existsSync(FIKSTUR))("Zirve tam yıl doğrulaması", () => {
  it("aktarım + 12 ay puantaj -> Zirve ile kişi-ay eşleşmesi", () => {
    const { onizleme, karsilastirma } = JSON.parse(readFileSync(FIKSTUR, "utf-8")) as
      { onizleme: ZirveOnizleme; karsilastirma: ZirveKarsilastirmaVerisi };
    const klasor = mkdtempSync(join(tmpdir(), "bordro-tamyil-"));
    const vt = new Veritabani(join(klasor, "t.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const firma = ekle(vt, "firma", { kod: "Z", unvan: "Zirve doğrulama" });
      const o = aktarimKarsilastir(vt, firma, onizleme);
      aktarimUygula(vt, firma, onizleme.baslangic, o.subeler, onizleme.personeller);
      const t0 = Date.now();
      const a = zirvePuantajAktar(vt, firma, karsilastirma, karsilastirma.donemler);
      const sure = Date.now() - t0;
      const bas = karsilastirma.donemler[0]!;
      const son = karsilastirma.donemler.at(-1)!;
      const tam = zirveKarsilastir(vt, firma, karsilastirma, { bas, son, toleransKurus: 0 });
      const tl1 = zirveKarsilastir(vt, firma, karsilastirma, { bas, son, toleransKurus: 100 });
      const yuzde = (u: number, t: number) => (t ? (100 * u / t).toFixed(2) : "-");
      console.log(`puantaj aktarımı ${sure} ms; ${a.aylar.map((x) => `${x.donem}:${x.aktarilan}/${x.atlanan}`).join(" ")}`);
      for (const u of a.uyarilar) console.log("  uyarı:", u.replace(/\d{11}/g, "<tc>"));
      console.log("alan            tam kuruş   ±1 TL");
      tam.ozet.forEach((x, i) => console.log(`${x.baslik.padEnd(18)} ${yuzde(x.uyan, x.toplam).padStart(7)}  ${yuzde(tl1.ozet[i]!.uyan, tl1.ozet[i]!.toplam).padStart(7)}  (${x.toplam})`));
      console.log("aylar (±1 TL):", tl1.aylar.map((x) => `${x.donem} ${x.ayni}/${x.eslesen} z${x.yalnizZirve} p${x.yalnizProgram} h${x.hatali}`).join(" | "));
      console.log("nedenler (±1 TL):", JSON.stringify(tl1.nedenler));
      const net = tl1.ozet.find((x) => x.alan === "netOdenecek")!;
      expect(net.toplam).toBeGreaterThan(5000);
      expect(net.uyan / net.toplam).toBeGreaterThan(0.9);
    } finally {
      vt.kapat();
      rmSync(klasor, { recursive: true, force: true });
    }
  }, 600_000);
});
