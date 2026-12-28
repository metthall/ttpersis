/** Hizmet tarihi: yeni kart yazılırken boşsa kıdem (yoksa işe giriş) ile dolar; dolu tarihe dokunulmaz; geçiş boş olanları doldurur (migration 0061). */
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRASYON_KLASORU, migrasyonDosyalari, migrasyonUygula, type Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

describe.skipIf(!pgVarMi())("hizmet tarihi varsayılanı", () => {
  let havuz: Havuz;
  let temizle: () => Promise<void>;
  let firma = 0, sube = 0;
  const ekle = async (ad: string, giris: string, kidem: string | null, hizmet: string | null) =>
    (await havuz.query(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, kidem_baslangic, hizmet_tarihi) VALUES ($1,$2,$3,'Örnek',$4,$5,$6) RETURNING id`,
      [firma, sube, ad, giris, kidem, hizmet])).rows[0].id as number;
  const hizmet = async (id: number) => (await havuz.query("SELECT hizmet_tarihi FROM personel WHERE id = $1", [id])).rows[0].hizmet_tarihi as string | null;

  beforeAll(async () => {
    ({ havuz, temizle } = await izoleSema());
    // 0061 öncesine kadar uygula, boş hizmet tarihli kartlar aç, sonra 0061'i uygula
    const onceki = mkdtempSync(join(tmpdir(), "mig-onceki-"));
    const tum = migrasyonDosyalari();
    for (const d of tum.filter((x) => x.surum < 61)) copyFileSync(join(MIGRASYON_KLASORU, `${String(d.surum).padStart(4, "0")}_${d.ad}.sql`), join(onceki, `${String(d.surum).padStart(4, "0")}_${d.ad}.sql`));
    await migrasyonUygula(havuz, onceki);
    firma = (await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('T','Test') RETURNING id")).rows[0].id;
    sube = (await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez') RETURNING id", [firma])).rows[0].id;
    bosKidemli = await ekle("A", "2026-03-01", "2025-08-04", null);
    bosKidemsiz = await ekle("B", "2026-03-01", null, null);
    doluEski = await ekle("C", "2026-03-01", "2025-08-04", "2020-01-15");
    await migrasyonUygula(havuz);
  });
  afterAll(async () => { await temizle?.(); });
  let bosKidemli = 0, bosKidemsiz = 0, doluEski = 0;

  it("geçiş: boşlar kıdemle (yoksa girişle) dolar, dolu olana dokunulmaz", async () => {
    expect(await hizmet(bosKidemli)).toBe("2025-08-04");
    expect(await hizmet(bosKidemsiz)).toBe("2026-03-01");
    expect(await hizmet(doluEski)).toBe("2020-01-15");
  });

  it("yeni kart: boş hizmet tarihi kıdemle, yoksa girişle dolar; elle girilen korunur", async () => {
    expect(await hizmet(await ekle("D", "2026-07-01", "2025-08-04", null))).toBe("2025-08-04");
    expect(await hizmet(await ekle("E", "2026-07-01", null, null))).toBe("2026-07-01");
    expect(await hizmet(await ekle("F", "2026-07-01", "2025-08-04", "2019-05-06"))).toBe("2019-05-06");
  });

  it("güncelleme: kıdem değişse ya da sıfırlansa hizmet tarihi yerinde kalır", async () => {
    const id = await ekle("G", "2026-07-01", "2025-08-04", "2019-05-06");
    await havuz.query("UPDATE personel SET kidem_baslangic = '2026-07-01' WHERE id = $1", [id]);
    expect(await hizmet(id)).toBe("2019-05-06");
  });
});
