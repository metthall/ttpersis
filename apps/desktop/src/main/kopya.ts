/**
 * Görüntüleyiciler için salt okunur kopya. Açık bir dosyanın üzerine yazılamayacağından (Windows kilidi)
 * her kopya yeni adla yazılır, `son.json` en yenisini gösterir; kullanılmayan eski kopyalar silinir.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { Veritabani } from "@bordro/db";
import log from "electron-log/main";

const ONEK = "bordro-kopya-";
const SAKLA = 3;

export async function kopyaYayinla(vt: Veritabani, klasor: string): Promise<string> {
  mkdirSync(klasor, { recursive: true });
  const ad = `${ONEK}${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 17)}.db`;
  const gecici = join(klasor, `${ad}.tmp`);
  await vt.kopyala(gecici);
  // Kopya WAL modunda gelir; salt okunur açılabilmesi için klasik günlük moduna çevir.
  const k = new DatabaseSync(gecici);
  k.exec("PRAGMA journal_mode = DELETE;");
  k.close();
  renameSync(gecici, join(klasor, ad));
  writeFileSync(join(klasor, "son.json"), JSON.stringify({ dosya: ad, zaman: new Date().toISOString() }));
  eskileriTemizle(klasor, ad);
  return join(klasor, ad);
}

function eskileriTemizle(klasor: string, son: string): void {
  const kopyalar = readdirSync(klasor).filter((f) => f.startsWith(ONEK) && f.endsWith(".db") && f !== son).sort().reverse();
  for (const f of kopyalar.slice(SAKLA - 1)) {
    try {
      rmSync(join(klasor, f));
    } catch {
      log.info(`kopya kullanımda, sonra silinecek: ${f}`); // bir görüntüleyici açık tutuyor
    }
  }
}

/** Görüntüleyici: klasördeki en yeni kopyanın yolu. */
export function sonKopya(klasor: string): string | null {
  const isaret = join(klasor, "son.json");
  if (!existsSync(isaret)) return null;
  const { dosya } = JSON.parse(readFileSync(isaret, "utf8")) as { dosya: string };
  const yol = join(klasor, dosya);
  return existsSync(yol) ? yol : null;
}
