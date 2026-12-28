/**
 * Kaydettikten sonra ekranların kendiliğinden yenilenmesi: duyuru toplama ve web istemcisinin yalnız BAŞARILI yazmada duyurması.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let basarili = true;
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); basarili = true;
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify(basarili ? { sonuc: 1 } : { hata: "x", mesaj: "olmadı" }), { status: basarili ? 200 : 422 })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function kur() {
  const t = await import("../../desktop/src/renderer/src/lib/tazele");
  const m = await import("../../desktop/src/renderer/src/web/api-istemci");
  m.apiKur(() => null);
  const duyan = vi.fn(); t.veriDinle(duyan);
  const api = (window as unknown as { api: Record<string, (...a: unknown[]) => Promise<unknown>> }).api;
  return { t, api, duyan };
}

describe("kayıttan sonra yenileme", () => {
  it("başarılı yazma duyurulur; art arda yazmalar tek duyuruda toplanır", async () => {
    const { api, duyan } = await kur();
    await api["kayit:ekle"]!("sube", {}); await api["kayit:sil"]!("sube", 1);
    expect(duyan).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(duyan).toHaveBeenCalledTimes(1);
    expect([...duyan.mock.calls[0]![0].yerel]).toEqual(["kayit:ekle", "kayit:sil"]);
  });
  it("okuma ve başarısız yazma duyurulmaz (yenileme döngüsü oluşmaz)", async () => {
    const { api, duyan } = await kur();
    await api["kayit:liste"]!("sube", {});
    basarili = false; await expect(api["kayit:ekle"]!("sube", {})).rejects.toThrow("olmadı");
    vi.advanceTimersByTime(1000);
    expect(duyan).not.toHaveBeenCalled();
  });
  it("seçenekler: hariç kanal, yalnız bu sekme, pencere içi", async () => {
    const { t } = await kur();
    const d = (uzak: boolean, ...k: string[]) => ({ uzak, yerel: new Set(k) });
    expect(t.tazelenmeli(d(false, "bordro:puantajKaydet"), { haric: ["bordro:puantajKaydet"] })).toBe(false);
    expect(t.tazelenmeli(d(false, "bordro:puantajKaydet", "kayit:ekle"), { haric: ["bordro:puantajKaydet"] })).toBe(true);
    expect(t.tazelenmeli(d(true), {})).toBe(true);
    expect(t.tazelenmeli(d(true), { uzak: false })).toBe(false);
    expect(t.tazelenmeli(d(true), { pencerede: true })).toBe(false);
  });
});
