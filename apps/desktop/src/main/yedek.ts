/** Yerel yedekler: userData/yedekler altında tarih damgalı SQLite kopyaları; en yeni N tanesi saklanır. */
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Veritabani } from "@bordro/db";
import type { YedekBilgisi } from "../shared/api";

const ONEK = "bordro-yedek-";

function damga(t = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
}

export function yedekleriListele(klasor: string): YedekBilgisi[] {
  mkdirSync(klasor, { recursive: true });
  return readdirSync(klasor)
    .filter((f) => f.startsWith(ONEK) && f.endsWith(".db"))
    .sort()
    .reverse()
    .map((f) => {
      const s = statSync(join(klasor, f));
      return { dosya: join(klasor, f), zaman: s.mtime.toISOString(), boyut: s.size };
    });
}

export async function yedekAl(vt: Veritabani, klasor: string, saklanacak: number): Promise<YedekBilgisi> {
  mkdirSync(klasor, { recursive: true });
  const yol = join(klasor, `${ONEK}${damga()}.db`);
  await vt.kopyala(yol);
  for (const eski of yedekleriListele(klasor).slice(Math.max(saklanacak, 1))) rmSync(eski.dosya, { force: true });
  const s = statSync(yol);
  return { dosya: yol, zaman: s.mtime.toISOString(), boyut: s.size };
}

/**
 * Şema yükseltmesinden önce eşzamanlı, tutarlı kopya (VACUUM INTO). Adı normal yedek önekiyle başlar:
 * Ayarlar > geri yükleme listesinde görünür. Hata fırlatırsa yükseltme yapılmamalı.
 */
export function yukseltmeYedegi(vt: Veritabani, klasor: string, hedefSurum: number): string {
  mkdirSync(klasor, { recursive: true });
  const yol = join(klasor, `${ONEK}${damga()}-yukseltme-v${vt.surum}-v${hedefSurum}.db`);
  vt.db.exec(`VACUUM INTO '${yol.replaceAll("'", "''")}'`);
  return yol;
}

/** Bugün yedek alınmadıysa true. */
export function gunlukYedekGerekli(klasor: string): boolean {
  const bugun = damga().slice(0, 8);
  return !yedekleriListele(klasor).some((y) => y.dosya.includes(`${ONEK}${bugun}`));
}
