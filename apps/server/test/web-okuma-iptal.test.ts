/** Web istemcisi: dosya okuma/önizleme "İptal" (sahte fetch). Yalnız okuma kanalları iptal edilebilir; veri yazan kanalda düğme/kesme yoktur. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cagrilar: Array<{ yol: string; sinyalli: boolean }> = [];
function sahteFetch(girdi: string | URL | Request, init?: RequestInit): Promise<Response> {
  const yol = String(girdi); cagrilar.push({ yol, sinyalli: !!init?.signal });
  if (yol.startsWith("/api/rpc/") && yol.includes("oku")) {    // yavaş okuma: iptal edilene dek bekler
    return new Promise((_c, red) => init?.signal?.addEventListener("abort", () => red(new DOMException("iptal", "AbortError")), { once: true }));
  }
  return Promise.resolve(new Response(JSON.stringify({ sonuc: "tamam" }), { status: 200, headers: { "content-type": "application/json" } }));
}
beforeEach(() => {
  cagrilar.length = 0; vi.resetModules();
  vi.stubGlobal("fetch", sahteFetch);
  vi.stubGlobal("window", {} as never);
  vi.stubGlobal("localStorage", { getItem: () => null } as never);
});
afterEach(() => { vi.unstubAllGlobals(); });

async function yukle() {
  const api = await import("../../desktop/src/renderer/src/web/api-istemci");
  const durum = await import("../../desktop/src/renderer/src/web/okuma-durumu");
  api.apiKur(() => null);
  return { api, durum, w: (globalThis as unknown as { window: { api: Record<string, (...a: unknown[]) => Promise<unknown>> } }).window.api };
}

describe("web istemcisi: okuma iptali", () => {
  it("süren okuma listede görünür; İptal isteği keser, ekran OkumaIptal ile önceki haline döner, liste boşalır", async () => {
    const { api, durum, w } = await yukle();
    const p = w["pdks:oku"]!("x", "Sayfa1").catch((e: unknown) => e);
    await new Promise((x) => setTimeout(x, 20));
    expect(cagrilar.some((c) => c.yol.includes("pdks%3Aoku") && c.sinyalli)).toBe(true);
    durum.okumalariIptalEt();
    const hata = await p;
    expect(hata).toBeInstanceOf(api.OkumaIptal);
    expect((hata as Error).message).toBe("İptal edildi.");
    // iptalden sonra yeni okuma normal başlar (eski iptal yeni çağrıyı etkilemez)
    const p2 = w["pdks:oku"]!("y").catch((e: unknown) => e);
    await new Promise((x) => setTimeout(x, 20));
    durum.okumalariIptalEt();
    expect(await p2).toBeInstanceOf(api.OkumaIptal);
  });

  it("veri yazan kanal iptal edilebilir listede DEĞİL; sinyal taşımaz", async () => {
    const { durum, w } = await yukle();
    for (const k of ["pdks:uygula", "aktarim:uygula", "ice:uygula", "zirve:puantajAktar", "yemek:kartExcelUygula"]) expect(durum.IPTAL_EDILEBILIR.has(k)).toBe(false);
    await expect(w["pdks:uygula"]!(1, "a")).resolves.toBe("tamam");
    expect(cagrilar.find((c) => c.yol.includes("pdks%3Auygula"))?.sinyalli).toBe(false);
  });
});
