/**
 * Web istemcisi: eski CSRF belirteci (aynı tarayıcıda başka sekmede yeniden giriş) durumları. Sahte sunucuyla (fetch taklidi).
 *  - aynı kullanıcı: yeni belirteç alınır, istek BİR kez yinelenir;
 *  - farklı kullanıcı: yinelenmez, sayfa yenilenir;
 *  - oturum yok: yinelenmez, giriş ekranına dönülür;
 *  - sunucudaki CSRF denetimi gevşetilmez (yinelemede de doğru belirteç şart).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Oturum { kullaniciId: number; csrf: string }
let sunucuOturumu: Oturum | null;
let cagrilar: Array<{ yol: string; csrf: string | undefined }>;
const yenile = vi.fn();

function sahteFetch(girdi: string | URL | Request, init?: RequestInit): Promise<Response> {
  const yol = String(girdi); const baslik = (init?.headers ?? {}) as Record<string, string>;
  cagrilar.push({ yol, csrf: baslik["x-csrf-token"] });
  const json = (d: unknown, durum = 200) => Promise.resolve(new Response(JSON.stringify(d), { status: durum, headers: { "content-type": "application/json" } }));
  if (yol === "/api/ben") return sunucuOturumu ? json({ kullaniciId: sunucuOturumu.kullaniciId, csrf: sunucuOturumu.csrf }) : json({ hata: "oturum-yok" }, 401);
  if (!sunucuOturumu) return json({ hata: "oturum-yok", mesaj: "Oturum yok" }, 401);
  if ((init?.method ?? "GET") !== "GET" && baslik["x-csrf-token"] !== sunucuOturumu.csrf) return json({ hata: "csrf-hatali", mesaj: "CSRF belirteci eksik veya hatalı" }, 403);
  return json({ sonuc: "tamam" });
}

async function istemci() {
  vi.resetModules();
  const m = await import("../../desktop/src/renderer/src/web/api-istemci");
  const dusen = vi.fn(); m.oturumDusunce(dusen);
  return { ...m, dusen };
}

beforeEach(() => {
  cagrilar = []; yenile.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", sahteFetch);
  vi.stubGlobal("location", { reload: yenile });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("web istemcisi: eski CSRF belirteci", () => {
  it("aynı kullanıcı, başka sekmede yeniden girilmiş: yeni belirteç alınır, istek bir kez yinelenir, sayfa yenilenmez", async () => {
    const m = await istemci();
    sunucuOturumu = { kullaniciId: 7, csrf: "yeni" };
    m.kimlikAyarla(7); m.csrfAyarla("eski");
    await expect(m.istek("POST", "/api/rpc/x", { a: [] })).resolves.toEqual({ sonuc: "tamam" });
    expect(cagrilar.map((c) => `${c.yol}:${c.csrf ?? ""}`)).toEqual(["/api/rpc/x:eski", "/api/ben:", "/api/rpc/x:yeni"]);
    vi.advanceTimersByTime(5000); expect(yenile).not.toHaveBeenCalled();
  });

  it("art arda birkaç istek aynı anda eski belirteçle gelirse /api/ben tek kez okunur", async () => {
    const m = await istemci();
    sunucuOturumu = { kullaniciId: 7, csrf: "yeni" };
    m.kimlikAyarla(7); m.csrfAyarla("eski");
    const sonuc = await Promise.all([m.istek("POST", "/api/rpc/a", {}), m.istek("POST", "/api/rpc/b", {}), m.istek("POST", "/api/rpc/c", {})]);
    expect(sonuc).toHaveLength(3);
    expect(cagrilar.filter((c) => c.yol === "/api/ben")).toHaveLength(1);
  });

  it("farklı kullanıcı girmiş: istek YİNELENMEZ, sayfa yenilenir", async () => {
    const m = await istemci();
    sunucuOturumu = { kullaniciId: 8, csrf: "baska" };
    m.kimlikAyarla(7); m.csrfAyarla("eski");
    await expect(m.istek("POST", "/api/rpc/x", { a: [] })).rejects.toMatchObject({ durum: 403, message: expect.stringContaining("başka bir kullanıcıyla") });
    expect(cagrilar.filter((c) => c.yol === "/api/rpc/x")).toHaveLength(1);   // yazma isteği yalnız bir kez gitti
    vi.advanceTimersByTime(2000); expect(yenile).toHaveBeenCalledTimes(1);
  });

  it("oturum kapalı: yinelenmez, giriş ekranına dönülür (oturumDustu)", async () => {
    const m = await istemci();
    sunucuOturumu = null;
    m.kimlikAyarla(7); m.csrfAyarla("eski");
    // sunucu önce csrf hatası gibi davransın, sonra oturum kapalı görünsün
    sunucuOturumu = { kullaniciId: 7, csrf: "yeni" };
    const f = vi.fn(sahteFetch); vi.stubGlobal("fetch", (g: string | URL | Request, i?: RequestInit) => { if (String(g) === "/api/ben") sunucuOturumu = null; return f(g, i); });
    await expect(m.istek("POST", "/api/rpc/x", {})).rejects.toMatchObject({ durum: 401 });
    expect(m.dusen).toHaveBeenCalled();
    expect(cagrilar.filter((c) => c.yol === "/api/rpc/x")).toHaveLength(1);
  });

  it("doğru belirteçle istek doğrudan geçer; yanlış belirteç yinelemede de reddedilir (denetim gevşemez)", async () => {
    const m = await istemci();
    sunucuOturumu = { kullaniciId: 7, csrf: "dogru" };
    m.kimlikAyarla(7); m.csrfAyarla("dogru");
    await expect(m.istek("POST", "/api/rpc/x", {})).resolves.toBeDefined();
    expect(cagrilar).toHaveLength(1);
    // /api/ben hep eski belirteci verirse (hatalı sunucu) ikinci denemede 403 olduğu gibi döner, sonsuz döngü yok
    const f2 = (g: string | URL | Request) => Promise.resolve(new Response(JSON.stringify(String(g) === "/api/ben" ? { kullaniciId: 7, csrf: "yine-yanlis" } : { hata: "csrf-hatali", mesaj: "CSRF" }), { status: String(g) === "/api/ben" ? 200 : 403 }));
    vi.stubGlobal("fetch", f2); m.csrfAyarla("x");
    await expect(m.istek("POST", "/api/rpc/y", {})).rejects.toMatchObject({ durum: 403 });
  });

  it("GET istekleri CSRF yenilemesi tetiklemez", async () => {
    const m = await istemci();
    sunucuOturumu = { kullaniciId: 7, csrf: "yeni" };
    m.kimlikAyarla(7); m.csrfAyarla("eski");
    await expect(m.istek("GET", "/api/herhangi")).resolves.toBeDefined();   // GET'te belirteç gönderilmez
    expect(cagrilar.filter((c) => c.yol === "/api/ben")).toHaveLength(0);
  });
});
