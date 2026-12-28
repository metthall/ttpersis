/**
 * Tarayıcıda Python betiği (Pyodide): betik sunucuda DEĞİL, bu sekmede ayrı bir işçide (betik-isci.ts) çalışır.
 * Güvenlik: işçinin servis kuralı ağı tamamen kapatır (connect-src 'none'); dosyaları yalnız bu ana sayfa /uygulama/pyodide/ altından getirir;
 * çalışma süresi sınırlıdır (aşılırsa işçi sonlandırılır); API'ye / oturuma erişemez. Pyodide dosyaları sunucuda `pyodide-kur.cmd` ile bir kez kurulur.
 */
import type { BetikKaynak, BetikSonuc } from "../../../shared/api";

const KOK = "/uygulama/pyodide/";
export const BETIK_ZAMAN_SINIRI_MS = 90_000;      // ilk çalıştırmada paket yükleme dahil
let isci: Worker | null = null;
let bekleyen: { id: number; ok: (s: BetikSonuc) => void; hata: (e: Error) => void } | null = null;
let sayac = 0;
let durumDinleyici: ((metin: string) => void) | null = null;

/** Sunucuda Pyodide kurulu mu (kurulum betiği manifest.json yazar)? */
export async function pyodideKurulu(): Promise<boolean> {
  try { return (await fetch(`${KOK}manifest.json`, { credentials: "omit" })).ok; } catch { return false; }
}

function sonlandir(): void { isci?.terminate(); isci = null; }

function isciAc(): Worker {
  if (isci) return isci;
  const w = new Worker(new URL("./betik-isci.ts", import.meta.url), { type: "module" });
  w.addEventListener("message", async (e: MessageEvent) => {
    const m = e.data;
    if (m.tur === "durum") { durumDinleyici?.(String(m.metin)); return; }
    if (m.tur === "getir") {
      // Yalnız /uygulama/pyodide/<ad> ve kimlik bilgisi (çerez) OLMADAN.
      const yol = String(m.yol);
      if (!/^\/uygulama\/pyodide\/[A-Za-z0-9][A-Za-z0-9._+-]{0,150}$/.test(yol)) { w.postMessage({ tur: "dosya", id: m.id, hata: "izin verilmeyen yol" }); return; }
      try {
        const r = await fetch(yol, { credentials: "omit" });
        if (!r.ok) throw new Error(`${r.status}`);
        const tampon = await r.arrayBuffer();
        w.postMessage({ tur: "dosya", id: m.id, tampon }, [tampon]);
      } catch (x) { w.postMessage({ tur: "dosya", id: m.id, hata: x instanceof Error ? x.message : String(x) }); }
      return;
    }
    if (m.tur === "sonuc" && bekleyen && bekleyen.id === m.id) {
      const b = bekleyen; bekleyen = null;
      if (m.hata) b.hata(new Error(m.hata)); else b.ok(m.sonuc as BetikSonuc);
    }
  });
  w.addEventListener("error", (e) => { if (bekleyen) { const b = bekleyen; bekleyen = null; sonlandir(); b.hata(new Error(e.message || "Python işçisi hata verdi")); } });
  isci = w;
  return w;
}

export async function betikCalistirWeb(kod: string, kaynaklar: BetikKaynak[], maas: string | null, durum?: (metin: string) => void): Promise<BetikSonuc> {
  if (!(await pyodideKurulu())) throw new Error("Python motoru bu sunucuda kurulu değil. Sunucu bilgisayarında hizmet\\pyodide-kur.cmd dosyasını bir kez çalıştırın.");
  if (bekleyen) throw new Error("Önceki betik hâlâ çalışıyor.");
  durumDinleyici = durum ?? null;
  const w = isciAc();
  const id = ++sayac;
  return new Promise<BetikSonuc>((ok, hata) => {
    const zaman = setTimeout(() => {
      bekleyen = null; sonlandir();
      ok({ stdout: "", hata: `Zaman sınırı (${BETIK_ZAMAN_SINIRI_MS / 1000} sn) aşıldı; betik durduruldu.`, grafikler: [], tablolar: [], yazimlar: [] });
    }, BETIK_ZAMAN_SINIRI_MS);
    bekleyen = { id, ok: (s) => { clearTimeout(zaman); ok(s); }, hata: (e) => { clearTimeout(zaman); hata(e); } };
    w.postMessage({ tur: "calistir", id, kod, kaynaklar, maas });
  });
}
