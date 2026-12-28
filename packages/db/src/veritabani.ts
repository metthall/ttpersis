/**
 * SQLite bağlantısı (Node/Electron yerleşik `node:sqlite`; yerel derleme gerektirmez).
 * Tek yazar ilkesi: düzenleme modunda yalnız Electron ana süreç açar; görüntüleme modunda salt okunur açılır.
 */
import { backup, DatabaseSync, type SQLInputValue } from "node:sqlite";
import { MIGRASYONLAR, type Migrasyon } from "./migrasyonlar.js";

export type Parametreler = Record<string, SQLInputValue>;

export interface AcmaSecenekleri {
  saltOkunur?: boolean;
  /** Denetim izine yazılacak kullanıcı adı. */
  kullanici?: string;
}

export class Veritabani {
  readonly db: DatabaseSync;
  readonly saltOkunur: boolean;
  readonly kullanici: string;

  constructor(readonly yol: string, secenek: AcmaSecenekleri = {}) {
    this.saltOkunur = secenek.saltOkunur ?? false;
    this.kullanici = secenek.kullanici ?? "yonetici";
    this.db = new DatabaseSync(yol, { readOnly: this.saltOkunur, enableForeignKeyConstraints: true });
    this.db.exec("PRAGMA busy_timeout = 5000;");
    if (!this.saltOkunur) {
      this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    }
  }

  get surum(): number {
    return (this.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  }

  /** Bekleyen migration'ları uygular; uygulananların sürümlerini döndürür. */
  migrasyonUygula(liste: readonly Migrasyon[] = MIGRASYONLAR): number[] {
    if (this.saltOkunur) throw new Error("Salt okunur veritabanında migration uygulanamaz");
    const uygulanan: number[] = [];
    for (const m of [...liste].sort((a, b) => a.surum - b.surum)) {
      if (m.surum <= this.surum) continue;
      this.islem(() => {
        this.db.exec(m.sql);
        this.db.exec(`PRAGMA user_version = ${m.surum}`);
      });
      uygulanan.push(m.surum);
    }
    return uygulanan;
  }

  /** fn'i tek bir yazma işleminde çalıştırır; hata olursa geri alır. İç içe çağrı dıştakine katılır. */
  islem<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const sonuc = fn();
      this.db.exec("COMMIT");
      return sonuc;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  tum<T>(sql: string, p: Parametreler = {}): T[] {
    return this.db.prepare(sql).all(p) as T[];
  }

  tek<T>(sql: string, p: Parametreler = {}): T | undefined {
    return this.db.prepare(sql).get(p) as T | undefined;
  }

  calistir(sql: string, p: Parametreler = {}): { degisen: number; sonId: number } {
    this.yazmaKontrol();
    const r = this.db.prepare(sql).run(p);
    return { degisen: Number(r.changes), sonId: Number(r.lastInsertRowid) };
  }

  /** Tutarlı anlık kopya (görüntüleyiciler ve yedek için). Çalışırken alınabilir. */
  async kopyala(hedef: string): Promise<void> {
    await backup(this.db, hedef);
  }

  kapat(): void {
    if (this.db.isOpen) this.db.close();
  }

  yazmaKontrol(): void {
    if (this.saltOkunur) throw new Error("Görüntüleme modunda kayıt değiştirilemez");
  }
}
