// Hizmet bekçisi: sunucu takılırsa (süreç açık ama yanıt vermiyor) süreci sonlandırır; Windows hizmeti (WinSW) onu yeniden başlatır.
// Ayrı iş parçacığında çalışır: ana döngü kilitlense de denetim sürer. Yalnız TTPersis hizmeti açar (TT_BEKCI=1; ops/ttpersis.ps1).
// Herhangi bir HTTP yanıtı (503 dahil) "canlı" sayılır: veritabanı kapalıyken sunucuyu yeniden başlatmanın yararı yoktur.
import http from "node:http";
import https from "node:https";
import { writeSync } from "node:fs";
import { isMainThread, Worker, workerData } from "node:worker_threads";

/** Varsayılan: 30 sn'de bir bakar, 20 sn yanıt bekler; art arda 6 yanıtsız denemede (en az 3 dk) sonlandırır. Uzun hesaplar yanlışlıkla kesilmesin diye geniş. */
export function bekciBaslat({ https: tls, host, port, araMs = 30_000, beklemeMs = 20_000, sinir = 6 }) {
  const adres = host === "0.0.0.0" ? "127.0.0.1" : host === "::" ? "::1" : host;
  const w = new Worker(new URL(import.meta.url), { workerData: { bekci: true, tls, adres, port, araMs, beklemeMs, sinir }, execArgv: [] });
  w.on("error", (e) => console.error(JSON.stringify({ zaman: new Date().toISOString(), seviye: "hata", ileti: "bekçi durdu", hata: e.message })));
  w.unref();
  return w;
}

if (!isMainThread && workerData?.bekci) {
  const { tls, adres, port, araMs, beklemeMs, sinir } = workerData;
  let yanitsiz = 0;
  const bak = () => new Promise((coz) => {
    // Kendi sürecine yerel bağlantı: sertifikanın geçerliliği değil, yanıt verip vermediği ölçülür.
    const i = (tls ? https : http).get({ host: adres, port, path: "/api/saglik", agent: false, rejectUnauthorized: false }, (r) => { r.resume(); clearTimeout(z); coz(true); });
    const z = setTimeout(() => i.destroy(new Error("zaman aşımı")), beklemeMs);
    i.on("error", () => { clearTimeout(z); coz(false); });
  });
  for (;;) {
    await new Promise((r) => setTimeout(r, araMs));
    yanitsiz = (await bak()) ? 0 : yanitsiz + 1;
    if (yanitsiz < sinir) continue;
    writeSync(2, `${JSON.stringify({ zaman: new Date().toISOString(), seviye: "hata", ileti: "sunucu yanıt vermiyor; süreç sonlandırılıyor, hizmet yeniden başlatacak", deneme: yanitsiz })}\n`);
    process.kill(process.pid, "SIGKILL");
  }
}
