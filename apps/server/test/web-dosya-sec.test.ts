/** Web istemcisi: dosya seçtiren kanallar ortak seçiciden (bilgisayar ya da veri kaynağı menüsü) geçer; dosya belirteç olarak döner, vazgeçilirse ekran değişmez. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", {} as never);
  vi.stubGlobal("localStorage", { getItem: () => null } as never);
});
afterEach(() => { vi.unstubAllGlobals(); });

async function yukle(secilen: File[]) {
  const api = await import("../../desktop/src/renderer/src/web/api-istemci");
  const { dosyaSeciciKur } = await import("../../desktop/src/renderer/src/lib/dosya-sec");
  const cagri: Array<[string, boolean]> = [];
  dosyaSeciciKur(async (u, c) => { cagri.push([u, c]); return secilen; });
  api.apiKur(() => null);
  return { api, cagri, w: (globalThis as unknown as { window: { api: Record<string, (...a: unknown[]) => Promise<unknown>> } }).window.api };
}

describe("web istemcisi: dosya seçme", () => {
  it("seçilen dosyalar belirteç olur", async () => {
    const { cagri, w } = await yukle([new File(["x"], "liste.pdf"), new File(["y"], "iki.pdf")]);
    expect(await w["dosya:belgeSec"]!()).toEqual([expect.stringMatching(/^yukleme-\d+\/liste\.pdf$/), expect.stringMatching(/^yukleme-\d+\/iki\.pdf$/)]);
    expect(cagri).toEqual([[expect.stringContaining(".pdf"), true]]);
  });
  it("vazgeçilirse tekli seçim null, çoklu seçim boş liste döner", async () => {
    const { w } = await yukle([]);
    expect(await w["dosya:kapamaSec"]!()).toBeNull();
    expect(await w["dosya:belgeSec"]!()).toEqual([]);
  });
  it("kaynaktan alınan dosya sunucunun verdiği adla gelir; ret nedeni ekrana ulaşır", async () => {
    const { api } = await yukle([]), adres: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { adres.push(u); return adres.length === 1 ? new Response("veri", { headers: { "content-disposition": "attachment; filename=\"dosya\"; filename*=UTF-8''Kas%C4%B1m.xlsx" } }) : new Response(JSON.stringify({ hata: "izin-yok", mesaj: "İzniniz yok" }), { status: 403 }); });
    const f = await api.kaynaktanDosya(7, "Alt/Kasım.csv", ["xlsx"]);
    expect([f.name, await f.text(), new URL(adres[0]!, "http://x").searchParams.get("yol")]).toEqual(["Kasım.xlsx", "veri", "Alt/Kasım.csv"]);
    await expect(api.kaynaktanDosya(7, null, ["xlsx"])).rejects.toThrow("İzniniz yok");
  });
});
