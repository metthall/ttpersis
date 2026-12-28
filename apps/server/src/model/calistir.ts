/**
 * Model sorgusunu PostgreSQL'de çalıştırır: adlı parametreler (:ad) $n'ye çevrilir, işlem salt okunur ve zaman aşımlıdır.
 * Kullanıcı SQL yazmaz; SQL yalnız `@bordro/db/veri-modeli` derleyicisinden gelir.
 */
import type { Havuz } from "@bordro/db-pg";
import type { DerlenmisSorgu, IzinVarMi, ModelSonucu, ModelSorgusu, OlcuKutuphanesi } from "@bordro/db/veri-modeli";
import { ModelHatasi, sorguDerle } from "@bordro/db/veri-modeli";
import { HttpHatasi } from "../kimlik.js";

/** ":ad" adlı parametreleri sırayla $1, $2…'ye çevirir ("::" tür dönüşümleri ve metin sabitleri etkilenmez). */
export function konumsala(sql: string, parametreler: DerlenmisSorgu["parametreler"]): { text: string; values: unknown[] } {
  const sira: string[] = [];
  const text = sql.replace(/(?<![:\w]):([A-Za-z_]\w*)/g, (_, ad: string) => {
    let i = sira.indexOf(ad);
    if (i < 0) { if (!(ad in parametreler)) throw new ModelHatasi(`Sorgu parametresi eksik: ${ad}`); sira.push(ad); i = sira.length - 1; }
    return `$${i + 1}`;
  });
  return { text, values: sira.map((a) => parametreler[a]) };
}

export interface CalistirGirdisi { izin: IzinVarMi; firmalar: number[] | null; firmaId: number | null; kutuphane: OlcuKutuphanesi }

export async function modelCalistir(db: Havuz, sorgu: ModelSorgusu, g: CalistirGirdisi): Promise<ModelSonucu> {
  const d = sorguDerle(sorgu, g.firmaId, g.kutuphane, { izin: g.izin, firmalar: g.firmalar });
  const { text, values } = konumsala(d.sql, d.parametreler);
  const c = await db.connect();
  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout = 15000");
    const r = await c.query(text, values);
    await c.query("COMMIT");
    const kesildi = r.rows.length > d.limit;
    const satirlar = (kesildi ? r.rows.slice(0, d.limit) : r.rows) as ModelSonucu["satirlar"];
    // pg: NUMERIC/BIGINT metin döner; sayı kolonlarını sayıya çevir.
    for (const k of d.kolonlar) {
      if (k.veriTuru === "metin" || k.veriTuru === "tarih") continue;
      for (const s of satirlar) { const v = s[k.anahtar]; if (typeof v === "string" && v !== "" && !Number.isNaN(Number(v))) s[k.anahtar] = Number(v); }
    }
    return { kolonlar: d.kolonlar, satirlar, sql: d.sql, kesildi };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    const kod = (e as { code?: string }).code;
    if (kod === "57014") throw new HttpHatasi(422, "zaman-asimi", "Sorgu çok uzun sürdü; süzgeç ekleyip daraltın");
    // Ölçü dili / tür uyumsuzluğu gibi SQL hataları kullanıcıya anlaşılır gelir (SQL metni sızmaz).
    if (kod && /^(22|42)/.test(kod)) throw new HttpHatasi(422, "gecersiz-girdi", `Sorgu çalıştırılamadı: ${(e as Error).message}`);
    throw e;
  } finally {
    c.release();
  }
}
