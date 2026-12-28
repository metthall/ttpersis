import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Veritabani, ekle, puantajKaydet, veriKontrolu } from "../src/index.js";

describe("veri kontrolü", () => {
  it("temiz veritabanında sorun yok; bozuk kayıtlar bulunur", () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-bakim-"));
    const vt = new Veritabani(join(klasor, "t.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f1 = ekle(vt, "firma", { kod: "A", unvan: "A" });
      const f2 = ekle(vt, "firma", { kod: "B", unvan: "B" });
      const s1 = ekle(vt, "sube", { firma_id: f1, kod: "1", ad: "M", isveren_istisna_orani: "0.02" });
      const s2 = ekle(vt, "sube", { firma_id: f2, kod: "1", ad: "M", isveren_istisna_orani: "0.02" });
      const p = ekle(vt, "personel", { firma_id: f1, sube_id: s1, ad: "A", soyad: "B", ise_giris: "2026-01-01", ucret_kurus: 3000000 });
      puantajKaydet(vt, f1, 2026, 1, [{ personelId: p, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} } }]);
      expect(veriKontrolu(vt).filter((k) => k.adet > 0)).toEqual([]);
      // Kurallar dışı yazılmış veri (ekran/IPC kontrolleri atlanarak)
      vt.calistir("UPDATE personel SET sube_id = :s WHERE id = :p", { s: s2, p });
      vt.calistir("UPDATE bordro_satiri SET net_odenecek_kurus = net_odenecek_kurus + 1");
      const bulunan = veriKontrolu(vt).filter((k) => k.adet > 0).map((k) => k.kod);
      expect(bulunan).toEqual(["personel-sube", "satir-net"]);
    } finally {
      vt.kapat();
      rmSync(klasor, { recursive: true, force: true });
    }
  });
});
