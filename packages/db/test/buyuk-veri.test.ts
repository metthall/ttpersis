/**
 * Büyük veri hız ölçümü (Faz 10): 1.200 personel, 3 şube, 12 ay — bordro açma, puantaj kaydı, kilit, rapor, beyanname.
 * Uzun sürdüğü için yalnız BORDRO_BUYUK=1 ile çalışır:  BORDRO_BUYUK=1 npx vitest run test/buyuk-veri.test.ts
 */
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  Veritabani, aphbVerisi, bordroGetir, donemKilitle, ekle, maliyetRaporu, muhsgkVerisi, puantajKaydet, veriKontrolu,
} from "../src/index.js";

const KISI = 1200;

describe.skipIf(!process.env.BORDRO_BUYUK)("büyük veri", () => {
  it(`${KISI} personel × 12 ay`, () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-buyuk-"));
    const vt = new Veritabani(join(klasor, "t.db"), { kullanici: "test" });
    const sure: Record<string, number[]> = {};
    const olc = <T>(ad: string, fn: () => T): T => {
      const t = performance.now();
      const r = fn();
      (sure[ad] ??= []).push(performance.now() - t);
      return r;
    };
    try {
      vt.migrasyonUygula();
      const firma = ekle(vt, "firma", { kod: "B", unvan: "Büyük" });
      const subeler = [1, 2, 3].map((k) => ekle(vt, "sube", { firma_id: firma, kod: String(k), ad: `Ş${k}`, isveren_istisna_orani: "0.02" }));
      vt.islem(() => {
        for (let i = 0; i < KISI; i++) {
          ekle(vt, "personel", { firma_id: firma, sube_id: subeler[i % 3]!, ad: "P", soyad: String(i), ise_giris: "2025-06-01",
            ucret_kurus: 2807550 + (i % 50) * 50000, grup: i % 17 === 0 ? "EMEKLİ" : "NORMAL" });
        }
      });
      for (let ay = 1; ay <= 12; ay++) {
        const b = olc("bordroGetir (taslak)", () => bordroGetir(vt, firma, 2026, ay));
        const kayit = b.satirlar.map((s, i) => ({ personelId: s.personelId, puantaj: {
          ...s.puantaj, fm1Saat: i % 5 === 0 ? "10" : "0", odemeler: (i % 7 === 0 ? { "YEMEK ÜCRETİ": 300000 } : {}) as Record<string, number> } }));
        olc("puantajKaydet (tüm ay)", () => puantajKaydet(vt, firma, 2026, ay, kayit));
        olc("donemKilitle", () => donemKilitle(vt, firma, 2026, ay));
        olc("bordroGetir (kilitli)", () => bordroGetir(vt, firma, 2026, ay));
      }
      olc("maliyetRaporu 12 ay / personel", () => maliyetRaporu(vt, firma, "2026-01", "2026-12", "PERSONEL"));
      olc("aphbVerisi", () => aphbVerisi(vt, firma, 2026, 12));
      olc("muhsgkVerisi", () => muhsgkVerisi(vt, firma, 2026, 12));
      olc("veriKontrolu", () => veriKontrolu(vt));
      const ort = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
      console.log(`${KISI} personel, DB ${(statSync(vt.yol).size / 1024 / 1024).toFixed(1)} MB (WAL hariç)`);
      for (const [ad, l] of Object.entries(sure)) {
        console.log(`${ad.padEnd(32)} ort ${ort(l).toFixed(0).padStart(6)} ms  en çok ${Math.max(...l).toFixed(0).padStart(6)} ms`);
      }
      expect(ort(sure["bordroGetir (taslak)"]!)).toBeLessThan(10_000);
      expect(ort(sure["bordroGetir (kilitli)"]!)).toBeLessThan(3_000);
    } finally {
      vt.kapat();
      rmSync(klasor, { recursive: true, force: true });
    }
  }, 900_000);
});
