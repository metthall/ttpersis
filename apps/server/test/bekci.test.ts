/** Hizmet bekçisi: takılan süreci sonlandırır; yanıt veren (503 dahil) sürece dokunmaz. */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const KOK = fileURLToPath(new URL("..", import.meta.url));
const calistir = (takil: boolean) => new Promise<{ kod: number | null; hata: string }>((coz) => {
  const kod = `
    import { createServer } from "node:http";
    import { bekciBaslat } from "./src/bekci.mjs";
    const s = createServer((i, y) => { y.writeHead(503); y.end("{}"); });
    s.listen(0, "127.0.0.1", () => {
      bekciBaslat({ https: false, host: "0.0.0.0", port: s.address().port, araMs: 100, beklemeMs: 200, sinir: 3 });
      ${takil ? "setTimeout(() => { for (;;) {} }, 300);" : "setTimeout(() => process.exit(7), 2500);"}
    });`;
  const p = spawn(process.execPath, ["--input-type=module", "-e", kod], { cwd: KOK, stdio: ["ignore", "ignore", "pipe"] });
  let hata = "";
  p.stderr.on("data", (d) => { hata += String(d); });
  p.on("exit", (k) => coz({ kod: k, hata }));
});

describe("hizmet bekçisi", () => {
  it("ana döngü kilitlenirse süreci sonlandırır", async () => {
    const r = await calistir(true);
    expect(r.hata).toContain("sunucu yanıt vermiyor");
    expect(r.kod).not.toBe(0);
  }, 20_000);
  it("503 yanıtı canlı sayılır", async () => {
    expect(await calistir(false)).toEqual({ kod: 7, hata: "" });
  }, 20_000);
});
