/**
 * Python betiği işçisi (Pyodide, tarayıcı içi). Sunucu bu dosyayı AĞSIZ bir güvenlik kuralıyla servis eder (connect-src 'none'):
 * burada fetch / XHR / WebSocket çalışmaz; uygulama API'sine, oturuma ve dışarıya erişilemez. Pyodide dosyaları (wasm, standart kütüphane, paketler)
 * ana sayfadan, yalnız /uygulama/pyodide/ altından, mesajla gelir. Ana sayfa bu işçiyi zaman sınırı aşılınca öldürür.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const KOK = "/uygulama/pyodide/";
const bekleyen = new Map<number, { ok: (b: ArrayBuffer) => void; hata: (e: Error) => void }>();
let sayac = 0;
const gonder = (m: unknown, aktarim?: Transferable[]) => (self as unknown as Worker).postMessage(m, aktarim ?? []);

/** Pyodide'in fetch'i buraya gelir: ana sayfaya sorulur (yalnız /uygulama/pyodide/ altı kabul edilir). */
function getir(yol: string): Promise<ArrayBuffer> {
  return new Promise((ok, hata) => { const id = ++sayac; bekleyen.set(id, { ok, hata }); gonder({ tur: "getir", id, yol }); });
}
function adKokle(girdi: any): string {
  const u = typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : String(girdi?.url ?? girdi);
  const yol = new URL(u, "http://x" + KOK).pathname;
  const i = yol.indexOf(KOK);
  if (i < 0) throw new Error(`Bu adrese erişim yok: ${yol}`);
  return yol.slice(i);
}
(self as any).fetch = async (girdi: any) => {
  const yol = adKokle(girdi);
  const tampon = await getir(yol);
  const tur = yol.endsWith(".wasm") ? "application/wasm" : yol.endsWith(".json") ? "application/json" : "application/octet-stream";
  return new Response(tampon, { status: 200, headers: { "content-type": tur } });
};

const PY = String.raw`
import base64, contextlib, io, json, math, traceback
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

MAKS_SATIR = 500

def _hucre(v):
    if v is None: return None
    try:
        if isinstance(v, float) and math.isnan(v): return None
        if hasattr(v, "item"): v = v.item()
    except Exception: pass
    return v if isinstance(v, (int, float, str)) else str(v)

def calistir(girdi_json):
    girdi = json.loads(girdi_json)
    kod, kaynaklar, maas = girdi["kod"], girdi["kaynaklar"], girdi.get("maas")
    veri = {k["ad"]: pd.DataFrame(k["satirlar"], columns=k["basliklar"]) for k in kaynaklar}
    for k in kaynaklar:
        takma = (k.get("takma") or "").strip()
        if takma and takma not in veri: veri[takma] = veri[k["ad"]]
    ortam = {"__name__": "betik", "pd": pd, "plt": plt, "np": np, "veri": veri, "maas": veri.get(maas) if maas else None, "cikti": {}, "yaz": {}}
    cikti = io.StringIO(); hata = None
    plt.close("all")
    with contextlib.redirect_stdout(cikti), contextlib.redirect_stderr(cikti):
        try:
            exec(compile(kod, "<betik>", "exec"), ortam)
        except BaseException:
            hata = traceback.format_exc(limit=-3)
    grafikler = []
    for no in plt.get_fignums():
        buf = io.BytesIO()
        plt.figure(no).savefig(buf, format="png", dpi=120, bbox_inches="tight", facecolor="white")
        grafikler.append(base64.b64encode(buf.getvalue()).decode("ascii"))
    plt.close("all")
    def tabloya(adaylar, sinir):
        s = []
        for ad, df in adaylar.items():
            if not isinstance(df, pd.DataFrame): continue
            d = df if sinir is None else df.head(sinir)
            s.append({"ad": str(ad), "basliklar": [str(c) for c in d.columns], "satirlar": [[_hucre(v) for v in r] for r in d.itertuples(index=False)], "kesildi": sinir is not None and len(df) > sinir})
        return s
    adaylar = dict(ortam["cikti"]) if isinstance(ortam.get("cikti"), dict) else {}
    if isinstance(ortam.get("sonuc"), pd.DataFrame): adaylar = {"sonuc": ortam["sonuc"], **adaylar}
    yazimlar = tabloya(dict(ortam["yaz"]) if isinstance(ortam.get("yaz"), dict) else {}, None)
    return json.dumps({"stdout": cikti.getvalue()[-20000:], "hata": hata, "grafikler": grafikler, "tablolar": tabloya(adaylar, MAKS_SATIR), "yazimlar": yazimlar}, ensure_ascii=False)
`;

let hazir: Promise<any> | null = null;
async function hazirla(): Promise<any> {
  gonder({ tur: "durum", metin: "Python hazırlanıyor (ilk açılışta biraz sürer)…" });
  const modul = await import(/* @vite-ignore */ `${KOK}pyodide.mjs`);
  const py = await modul.loadPyodide({ indexURL: KOK, lockFileURL: `${KOK}pyodide-lock.json`, stdout: () => undefined, stderr: () => undefined });
  await py.loadPackage(["numpy", "pandas", "matplotlib"]);
  await py.runPythonAsync(PY);
  return py;
}

self.addEventListener("message", async (e: MessageEvent) => {
  const m = e.data;
  if (m.tur === "dosya") { const b = bekleyen.get(m.id); bekleyen.delete(m.id); if (b) m.hata ? b.hata(new Error(m.hata)) : b.ok(m.tampon); return; }
  if (m.tur !== "calistir") return;
  try {
    hazir ??= hazirla();
    const py = await hazir;
    const sonuc = py.globals.get("calistir")(JSON.stringify({ kod: m.kod, kaynaklar: m.kaynaklar, maas: m.maas }));
    gonder({ tur: "sonuc", id: m.id, sonuc: JSON.parse(String(sonuc)) });
  } catch (x) {
    hazir = null; // sonraki çalıştırmada yeniden dene
    gonder({ tur: "sonuc", id: m.id, hata: x instanceof Error ? x.message : String(x) });
  }
});
