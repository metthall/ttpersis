import { afterEach, describe, expect, it } from "vitest";
import { PythonIsci } from "../src/cikti/isci.js";

const eski = process.env.TT_PYTHON;
afterEach(() => { if (eski === undefined) delete process.env.TT_PYTHON; else process.env.TT_PYTHON = eski; });

describe("Python işçisi başlatılamazsa", () => {
  it("komut yoksa bütün bekleyen istekler zaman aşımını beklemeden açık iletiyle reddedilir; sonraki istek de asılı kalmaz", async () => {
    process.env.TT_PYTHON = "olmayan-python-komutu";
    const i = new PythonIsci();
    const beklenen = { durum: 503, kod: "isci-calismiyor", message: expect.stringContaining("python-kur.cmd") };
    await Promise.all([1, 2].map(() => expect(i.cagir("pdks.dosyaOku", {}, 60_000)).rejects.toMatchObject(beklenen)));
    await expect(i.cagir("pdks.dosyaOku", {}, 60_000)).rejects.toMatchObject(beklenen);
    i.durdur();
  }, 5_000);

  it("süreç açılıp hemen kapanırsa da reddedilir", async () => {
    process.env.TT_PYTHON = process.execPath; // node "-m isci" argümanını tanımaz, hatayla çıkar
    const i = new PythonIsci();
    await expect(i.cagir("pdks.dosyaOku", {}, 60_000)).rejects.toMatchObject({ durum: 503 });
    i.durdur();
  }, 5_000);
});

describe("Python kurulumu: araç bulma ve python-kur --kontrol", () => {
  it("venvPython / uvBul var olan dosya yolu ya da null döner (hata atmaz)", async () => {
    const { venvPython, uvBul } = await import("../src/cikti/isci.js");
    for (const y of [venvPython(), uvBul()]) expect(y === null || typeof y === "string").toBe(true);
  });
  it("python-kur.mjs --kontrol tek satır JSON verir ve hiçbir şey kurmaz", async () => {
    const { spawnSync } = await import("node:child_process");
    const { fileURLToPath } = await import("node:url");
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/python-kur.mjs", import.meta.url)), "--kontrol"], { encoding: "utf8", timeout: 20_000 });
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout.trim());
    expect(typeof j.ok).toBe("boolean");
    expect(typeof j.neden).toBe("string");
  });
});
