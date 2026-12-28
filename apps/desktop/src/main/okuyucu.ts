/**
 * Okuma iş parçacığının istemcisi. Okumalar ve yazmalar geliş sırasını korur: yazma, kendisinden önce gelen okumalar
 * bitince çalışır; sonra gelen okumalar da o yazmayı bekler. Böylece eski veriyle hesaplanmış bir yanıt, sonraki
 * kaydın yanıtından sonra arayüze ulaşıp onu ezemez.
 */
/// <reference types="electron-vite/node" />
import { Worker } from "node:worker_threads";
import type { Veritabani } from "@bordro/db";
import log from "electron-log/main";
import type { OkumaArgumanlari, OkumaIsi, OkumaSonucu, OkumaYaniti } from "./okuma";
import isciYolu from "./okuma.isci?modulePath";

interface Bekleyen { coz: (v: unknown) => void; reddet: (e: Error) => void }

export class Okuyucu {
  private isci: Worker | null = null;
  private sira = 0;
  private readonly bekleyen = new Map<number, Bekleyen>();
  private bosalmaBekleyen: Array<() => void> = [];
  private kapi: Promise<void> = Promise.resolve();

  /** vt her işte yeniden okunur: geri yükleme ya da yeni görüntüleme kopyasından sonra güncel dosya kullanılır. */
  constructor(private readonly vt: () => Veritabani) {}

  async oku<K extends OkumaIsi>(is: K, ...args: OkumaArgumanlari<K>): Promise<OkumaSonucu<K>> {
    await this.kapi;
    const id = ++this.sira;
    const { yol, kullanici } = this.vt();
    return new Promise<OkumaSonucu<K>>((coz, reddet) => {
      const isci = this.baslat();
      this.bekleyen.set(id, { coz: coz as Bekleyen["coz"], reddet });
      isci.postMessage({ id, is, yol, kullanici, args });
    });
  }

  async yaz<T>(fn: () => T | Promise<T>): Promise<T> {
    const onceki = this.kapi;
    let birak!: () => void;
    this.kapi = new Promise<void>((r) => { birak = r; });
    try {
      await onceki;
      if (this.bekleyen.size) await new Promise<void>((r) => this.bosalmaBekleyen.push(r));
      return await fn();
    } finally {
      birak();
    }
  }

  durdur(): void {
    void this.isci?.terminate();
  }

  private baslat(): Worker {
    if (this.isci) return this.isci;
    const isci = new Worker(isciYolu);
    isci.on("message", (y: OkumaYaniti) => {
      const b = this.bekleyen.get(y.id);
      if (!b) return;
      this.bekleyen.delete(y.id);
      if ("hata" in y) {
        const e = new Error(y.hata);
        e.stack = y.yigin ?? e.stack;
        b.reddet(e);
      } else b.coz(y.sonuc);
      this.bosaldiysaHaberVer();
    });
    isci.on("error", (e) => log.error("okuma iş parçacığı", e));
    // Beklenmedik kapanışta bekleyen işler hata alır; sonraki istek yeni parçacık başlatır
    isci.on("exit", (kod) => {
      if (this.isci === isci) this.isci = null;
      for (const b of this.bekleyen.values()) b.reddet(new Error(`Hesap işlemi beklenmedik biçimde kapandı (kod ${kod}); yeniden deneyin.`));
      this.bekleyen.clear();
      this.bosaldiysaHaberVer();
    });
    this.isci = isci;
    return isci;
  }

  private bosaldiysaHaberVer(): void {
    if (this.bekleyen.size) return;
    this.bosalmaBekleyen.splice(0).forEach((r) => r());
  }
}
