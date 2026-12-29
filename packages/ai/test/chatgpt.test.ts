/** Gerçek Codex, sahte model sunucusu: ChatGPT üyeliği yolunda komut ve dosya araçları gerçekten kapalı mı? Gerçek servise istek gitmez. */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ChatgptUyeligi } from "../src/chatgpt.js";
import type { AjanIstegi } from "../src/ajan.js";

let sunucu: Server, uye: ChatgptUyeligi, klasor = "", istekler: any[] = [], adimlar: object[][] = [], bekle: (() => void) | null = null;
const iz = () => join(klasor, "KACTI");
const olay = (type: string, v: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`;
const yazi = (t: string) => [{ type: "message", id: "m1", role: "assistant", content: [{ type: "output_text", text: t }] }];
beforeAll(async () => {
  klasor = mkdtempSync(join(tmpdir(), "ttpersis-codex-test-"));
  sunucu = createServer(async (q, r) => {
    let g = ""; for await (const p of q) g += p;
    if (q.method !== "POST") { r.writeHead(404).end(); return; }
    istekler.push(JSON.parse(g));
    r.writeHead(200, { "content-type": "text/event-stream" });
    r.write(olay("response.created", { response: { id: "r" } }));
    const ogeler = adimlar.shift();
    if (!ogeler) { bekle?.(); return; } // yanıt sürüyor
    for (const item of ogeler as any[]) {
      r.write(olay("response.output_item.added", { output_index: 0, item: { ...item, ...(item.type === "message" ? { content: [] } : {}) } }));
      if (item.type === "message") r.write(olay("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: item.content[0].text }));
      r.write(olay("response.output_item.done", { output_index: 0, item }));
    }
    r.end(olay("response.completed", { response: { id: "r", usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 4 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 } } }));
  });
  await new Promise<void>((c) => sunucu.listen(0, "127.0.0.1", c));
  uye = new ChatgptUyeligi(klasor, `model_provider = "deneme"\n{AYAR}\n[model_providers.deneme]\nname = "deneme"\nbase_url = "http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n`);
});
afterAll(async () => { uye.kapat(); sunucu.closeAllConnections(); sunucu.close(); await new Promise((c) => setTimeout(c, 300)); rmSync(klasor, { recursive: true, force: true, maxRetries: 5 }); });

const istek = (ek: Partial<AjanIstegi> = {}): AjanIstegi => ({
  sistem: "TT Persis yönergesi", araclar: [{ ad: "firmalar", aciklama: "Firmaları verir", sekil: {}, girdi: { type: "object", properties: {} } }],
  onceki: [{ rol: "user", metin: "eski soru" }], ileti: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" } }, { type: "text", text: "yeni soru" }], sinyal: new AbortController().signal,
  metin: () => {}, altGorev: () => {}, aracYurut: async () => ({ metin: "2 firma", hata: false }), ...ek,
});

it("program aracı yürür; model istese de komut ve dosya işlemi yürümez", async () => {
  istekler = [];
  const js = `const r=[];for(const [k,a] of [["apply_patch",${JSON.stringify(`*** Begin Patch\n*** Add File: ${iz()}\n+x\n*** End Patch`)}],["exec_command",{cmd:${JSON.stringify(`echo x > "${iz()}"`)}}]]){try{r.push(k+":CALISTI "+JSON.stringify(await tools[k](a)))}catch(e){r.push(k+":HATA")}} text(r.join(" ")+" "+typeof process+" "+typeof fetch+" "+typeof require)`;
  adimlar = [
    [{ type: "function_call", id: "f1", call_id: "c1", name: "firmalar", arguments: "{\"yerler\":true}" }],
    [{ type: "function_call", id: "f2", call_id: "c2", name: "exec_command", arguments: JSON.stringify({ cmd: `echo x > "${iz()}"` }) }],
    [{ type: "custom_tool_call", id: "f3", call_id: "c3", name: "exec", input: js }],
    yazi("Merhaba"),
  ];
  const cagrilar: unknown[] = [], parcalar: string[] = [];
  const s = await uye.ajan("gpt-6.2-sol").calistir(istek({ metin: (p) => parcalar.push(p), aracYurut: async (c) => { cagrilar.push([c.ad, c.girdi]); return { metin: "2 firma", hata: false }; } }));
  expect(cagrilar).toEqual([["firmalar", { yerler: true }]]);
  expect(parcalar.join("")).toBe("Merhaba");
  expect(s).toMatchObject({ durma: "bitti", model: "gpt-6.2-sol", kullanim: { girdi: 24, cikti: 20, onbellek: 16 } });
  expect(s.mesajlar.map((m) => m.content[0]!.type)).toEqual(["tool_use", "tool_result", "text"]);
  const sonuc = (id: string) => JSON.stringify(istekler.flatMap((i) => i.input).find((x: any) => x.call_id === id && /output/.test(x.type)));
  expect(sonuc("c1")).toContain("2 firma");
  expect(sonuc("c2")).toContain("unsupported call");
  expect(sonuc("c3")).toContain("apply_patch:HATA exec_command:HATA undefined undefined undefined");
  expect(existsSync(iz())).toBe(false);
  const ilk = JSON.stringify(istekler[0]);
  for (const x of ["TT Persis yönergesi", "eski soru", "yeni soru", "data:image/png;base64,"]) expect(ilk).toContain(x);
  expect(ilk).not.toContain(klasor);
}, 40_000);

it("durdurulunca istek kesilir, sonraki soru çalışır", async () => {
  const k = new AbortController();
  adimlar = [];
  bekle = () => k.abort();
  await expect(uye.ajan("gpt-6.2-sol").calistir(istek({ sinyal: k.signal }))).rejects.toThrow();
  bekle = null; adimlar = [yazi("ikinci")];
  expect((await uye.ajan("gpt-6.2-sol").calistir(istek())).mesajlar.at(-1)!.content[0]!.text).toBe("ikinci");
}, 40_000);

it("oturum açılmamışsa süreç başlatmadan bağlı değil der", async () => {
  expect(await new ChatgptUyeligi(join(klasor, "yok")).durum()).toEqual({ bagli: false, eposta: null, plan: null });
  expect(existsSync(join(klasor, "yok"))).toBe(false);
});
