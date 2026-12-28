/**
 * Okuma iş parçacığı: her iş için salt okunur bağlantı açar, tek okuma işlemi içinde (tutarlı anlık görüntü) çalıştırır
 * ve kapatır. Bağlantı açık tutulmadığından yedekten geri yükleme ve görüntüleme kopyasının değişmesi etkilenmez.
 * Hesap önbelleği (bordro.ts) bu parçacığın belleğinde yaşar.
 */
import { parentPort } from "node:worker_threads";
import { Veritabani } from "@bordro/db";
import { OKUMA_ISLERI, type OkumaMesaji, type OkumaYaniti } from "./okuma";

const yanitla = (y: OkumaYaniti) => parentPort!.postMessage(y);

parentPort!.on("message", ({ id, is, yol, kullanici, args }: OkumaMesaji) => {
  let vt: Veritabani | undefined;
  try {
    vt = new Veritabani(yol, { saltOkunur: true, kullanici });
    vt.db.exec("BEGIN");
    const sonuc = (OKUMA_ISLERI[is] as (v: Veritabani, ...a: unknown[]) => unknown)(vt, ...args);
    vt.db.exec("COMMIT");
    yanitla({ id, sonuc });
  } catch (e) {
    yanitla({ id, hata: e instanceof Error ? e.message : String(e), yigin: e instanceof Error ? e.stack : undefined });
  } finally {
    vt?.kapat(); // yarım kalan okuma işlemi kapanışta geri alınır
  }
});
