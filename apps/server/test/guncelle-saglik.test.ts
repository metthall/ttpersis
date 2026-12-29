// Güncelleme aracının (ops/ttpersis.ps1) sağlık denetimi ayardaki porta bakmalı; bir kez yanlışlıkla 0 portuna bakıp sağlam sunucuya "sorunlu" demişti. Yalnız Windows'ta çalışır.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const DEPO = fileURLToPath(new URL("../../..", import.meta.url));

it.skipIf(process.platform !== "win32")("güncelleme sonrası sağlık denetimi çalışan sunucuyu bulur", { timeout: 60_000 }, async () => {
  const sunucu = createServer((_, y) => y.end(JSON.stringify({ durum: "ok", sema: 5, beklenen: 5 })));
  await new Promise<void>((ok) => sunucu.listen(0, "127.0.0.1", ok));
  try {
    // Aracın kendi Saglik işlevi dosyadan alınır ve araçtaki gibi, portu yerel değişkende tutan bir işlevin içinde çağrılır.
    const komut = `
      $ErrorActionPreference = 'Stop'
      $agac = [Management.Automation.Language.Parser]::ParseFile($env:DENEME_BETIK, [ref]$null, [ref]$null)
      $metin = $agac.Find({ param($x) $x -is [Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -eq 'Saglik' }, $true).Extent.Text
      function Dene { $DepoKlasoru = $env:DENEME_DEPO; $port = $env:DENEME_PORT; . ([scriptblock]::Create($metin)); (Saglik 6 '' 5).ok }
      Dene`;
    const p = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", komut], {
      env: { ...process.env, TT_DEV_HTTP: "1", TT_TLS_CERT: "", DENEME_DEPO: DEPO, DENEME_BETIK: `${DEPO}/ops/ttpersis.ps1`, DENEME_PORT: String((sunucu.address() as AddressInfo).port) },
    });
    let cikti = "";
    p.stdout.on("data", (d) => (cikti += d)); p.stderr.on("data", (d) => (cikti += d));
    await new Promise((ok) => p.on("close", ok));
    expect(cikti.trim()).toBe("True");
  } finally { sunucu.close(); }
});
