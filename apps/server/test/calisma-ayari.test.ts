import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { yedekAyariCoz, yedekAyariT } from "../src/calisma-ayari.js";
import { hataTemizle } from "../src/rotalar/isler.js";
import { eklentiler, modulDurumlari } from "../src/rotalar/moduller.js";
import { dosyaAyarlari } from "../src/rotalar/sunucu-ayarlari.js";
import { sonrakiSaat } from "../src/yedek-plan.js";
import { yedekZamanlayiciBaslat, type ZamanAyari } from "../src/yedek-zamanlayici.js";

describe("yedek ayarının kaynağı", () => {
  const coz = (sayfa: Record<string, string>, env = {}) => yedekAyariCoz(new Map(Object.entries(sayfa)), env);
  it("varsayılan < dosya < sayfa", () => {
    expect(coz({})).toMatchObject({ saat: { deger: "20:00", kaynak: "varsayilan" }, saklaGun: { deger: 7 }, telafiSaat: { deger: 12 } });
    const env = { TT_YEDEK_SAATLER: "19:30", TT_YEDEK_SAKLA: "10", TT_YEDEK_ESKI_SAAT: "6" };
    expect(coz({}, env)).toMatchObject({ saat: { deger: "19:30", kaynak: "dosya" }, saklaGun: { deger: 10, kaynak: "dosya" }, telafiSaat: { deger: 6, kaynak: "dosya" } });
    expect(coz({ "backup.time": "21:15", "backup.keep_local_days": "30" }, env)).toMatchObject({
      saat: { deger: "21:15", kaynak: "sayfa", temel: "19:30" }, saatler: [{ saat: 21, dk: 15 }], saklaGun: { deger: 30, kaynak: "sayfa", temel: 10 }, telafiSaat: { deger: 6 } });
  });
  it("tablodaki bozuk değer yedeği durdurmaz, yok sayılır", () => {
    expect(coz({ "backup.time": "99:99", "backup.keep_local_days": "1", "backup.catchup_hours": "x" })).toMatchObject({ saat: { deger: "20:00", kaynak: "varsayilan" }, saklaGun: { deger: 7 }, telafiSaat: { deger: 12 } });
  });
  it("girdi denetimi", () => {
    expect(yedekAyariT.parse({ "backup.time": "20:00, 9:05,20:00" })["backup.time"]).toBe("09:05, 20:00");
    for (const g of [{ "backup.time": "" }, { "backup.time": "25:00" }, { "backup.time": "1:00,2:00,3:00,4:00,5:00" }, { "backup.keep_local_days": 6 }, { "backup.keep_local_days": "30" }, { "backup.catchup_hours": 0 }, { TT_PORT: 1 }]) {
      expect(yedekAyariT.safeParse(g).success, JSON.stringify(g)).toBe(false);
    }
  });
  it("sıradaki saat", () => {
    const s = [{ saat: 12, dk: 0 }, { saat: 20, dk: 0 }];
    expect(sonrakiSaat(new Date(2026, 11, 29, 13, 0), s)).toEqual(new Date(2026, 11, 29, 20, 0));
    expect(sonrakiSaat(new Date(2026, 11, 31, 20, 0), s)).toEqual(new Date(2027, 0, 1, 12, 0));
  });
});

describe("zamanlayıcı sayfadaki saati kullanır", () => {
  let klasor: string, z: ReturnType<typeof yedekZamanlayiciBaslat> = null;
  beforeEach(() => { klasor = mkdtempSync(join(tmpdir(), "ayar-z-")); vi.useFakeTimers(); });
  afterEach(() => { z?.durdur(); vi.useRealTimers(); rmSync(klasor, { recursive: true, force: true }); });
  it("saat değişince yeniden başlatmadan geçerli olur; okunamazsa son bilinen kullanılır", async () => {
    const basari = () => writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ tamam: true, sonBasari: new Date().toISOString() }));
    vi.setSystemTime(new Date("2026-12-21T10:00:00")); basari();
    let oku: () => Promise<ZamanAyari> = async () => ({ saatler: [{ saat: 20, dk: 0 }], eskiSaat: 12 });
    const alinan: string[] = [];
    z = yedekZamanlayiciBaslat(() => {}, { TT_BACKUP_DIR: klasor, TT_BACKUP_PASSWORD: "u".repeat(16) }, async () => { const d = new Date(); alinan.push(`${d.getDate()} ${d.getHours()}:${d.getMinutes()}`); basari(); return 0; }, () => oku());
    await vi.advanceTimersByTimeAsync(3_600_000);
    oku = async () => ({ saatler: [{ saat: 14, dk: 30 }], eskiSaat: 12 });
    await vi.advanceTimersByTimeAsync(3_600_000);
    oku = async () => { throw new Error("veritabanı kapalı"); };
    await vi.advanceTimersByTimeAsync(30 * 3_600_000);
    expect(alinan).toEqual(["21 14:30", "22 14:30"]);
  });
});

describe("ekranda gizli değer görünmez", () => {
  it("dosya ayarları parola, kullanıcı adı ve klasör yolu içermez", () => {
    const m = JSON.stringify(dosyaAyarlari({ TT_PORT: "8444", TT_DB_NAME: "deneme_db", TT_DB_USER: "SIR_rol", TT_DB_PASSWORD: "SIR-parola", TT_BACKUP_DIR: "C:\\SIR", TT_BACKUP_PASSWORD: "SIR-yedek", TT_TLS_CERT: "C:\\SIR\\a.crt", TT_GOOGLE_CLIENT_SECRET: "SIR-google", TT_DB_READONLY_USER: "SIR_ro", TT_DB_READONLY_PASSWORD: "SIR-ro" }));
    expect(m).toContain("8444"); expect(m).toContain("deneme_db"); expect(m).not.toContain("SIR");
  });
  it("hata metninden adres, yol ve e-posta silinir", () => {
    const m = hataTemizle("Bağlanamadı https://sunucu.ornek/a?token=abc 10.0.0.5 kisi@ornek.com C:\\Gizli\\a.xlsx")!;
    for (const g of ["ornek", "abc", "10.0.0.5", "Gizli"]) expect(m).not.toContain(g);
    expect(hataTemizle("")).toBeNull();
  });
});

describe("modüller", () => {
  it("durum listesi docs/moduller.md'den okunur", () => {
    const l = modulDurumlari(readFileSync(new URL("../../../docs/moduller.md", import.meta.url), "utf8"));
    expect(l.length).toBeGreaterThan(10);
    for (const m of l) expect(m.durum, m.ad).toMatch(/^(TAMAM|SÜRÜYOR|ÖNİZLEME|DENEME|PLANLI|ARŞİVDE)/);
    expect(modulDurumlari("# boş")).toEqual([]);
  });
  it("eklenti: manifesti hatalı olan belirtilir, _örnek listelenmez", () => {
    const k = mkdtempSync(join(tmpdir(), "eklenti-"));
    try {
      for (const a of ["_example", "bozuk", "tamam"]) mkdirSync(join(k, a));
      writeFileSync(join(k, "tamam", "manifest.json"), JSON.stringify({ id: "tamam", name: "Uydurma", version: "0.0.1", description: "x", permissions: [] }));
      expect(eklentiler(k).map((e) => [e.ad, e.gecerli])).toEqual([["bozuk", false], ["Uydurma", true]]);
      expect(eklentiler()).toEqual([]);
    } finally { rmSync(k, { recursive: true, force: true }); }
  });
});
