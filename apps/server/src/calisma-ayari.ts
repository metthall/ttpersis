/**
 * Yönetim sayfası > Ayarlar'dan değişen çalışma ayarları: `ayar` tablosundaki `backup.*` satırları.
 * Öncelik: kod varsayılanı < server.env / ortam değişkeni < bu sayfa. Her kullanımda yeniden okunur; değişiklik için sunucu yeniden başlatılmaz.
 * Saklama gününü yedek betiği de (scripts/yedek-ortak.mjs `saklaGunuOku`) aynı satırdan okur.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import { z } from "zod";
import { saatleriCoz, VARSAYILAN_SAATLER } from "./yedek-plan.js";

export type AyarKaynagi = "sayfa" | "dosya" | "varsayilan";
export const saatYaz = (s: { saat: number; dk: number }): string => `${String(s.saat).padStart(2, "0")}:${String(s.dk).padStart(2, "0")}`;

const saatT = z.string().trim().max(40).transform((m, c) => {
  try {
    const l = [...new Set(saatleriCoz(m || "-").map(saatYaz))];
    if (l.length <= 4) return l.join(", ");
  } catch { /* aşağıda bildirilir */ }
  c.addIssue({ code: "custom", message: "Yedek saatini SS:DD biçiminde yazın (ör. 20:00). En çok 4 saat, virgülle ayrılır" });
  return z.NEVER;
});
const sayiT = (enAz: number, enCok: number, ad: string) => z.number(`${ad} sayı olmalı`).int(`${ad} tam sayı olmalı`).min(enAz, `${ad} en az ${enAz} olmalı`).max(enCok, `${ad} en çok ${enCok} olabilir`);
const gunT = sayiT(7, 365, "Saklama süresi"), telafiT = sayiT(1, 168, "Telafi süresi");

/** null: sayfadaki değeri kaldırır; dosyadaki ya da varsayılan değer geçerli olur. */
export const yedekAyariT = z.object({ "backup.time": saatT.nullable(), "backup.keep_local_days": gunT.nullable(), "backup.catchup_hours": telafiT.nullable() }).partial().strict();
export type YedekAyarAnahtari = "backup.time" | "backup.keep_local_days" | "backup.catchup_hours";
export const YEDEK_ANAHTARLARI: readonly YedekAyarAnahtari[] = ["backup.time", "backup.keep_local_days", "backup.catchup_hours"];

/** `temel`: sayfada değer olmasaydı geçerli olacak değer. */
export interface AyarDegeri<T> { deger: T; kaynak: AyarKaynagi; temel: T }
export interface YedekAyari { saat: AyarDegeri<string>; saklaGun: AyarDegeri<number>; telafiSaat: AyarDegeri<number>; saatler: { saat: number; dk: number }[] }

export async function hamYedekAyari(q: Sorgulayici): Promise<Map<string, string>> {
  return new Map((await q.query<{ anahtar: string; deger: string }>("SELECT anahtar, deger FROM ayar WHERE anahtar = ANY($1)", [YEDEK_ANAHTARLARI])).rows.map((r) => [r.anahtar, r.deger]));
}

function sec<T>(sayfa: { success: boolean; data?: T } | null, dosya: T | null, varsayilan: T): AyarDegeri<T> {
  const temel = dosya ?? varsayilan;
  if (sayfa?.success) return { deger: sayfa.data as T, kaynak: "sayfa", temel };
  return { deger: temel, kaynak: dosya === null ? "varsayilan" : "dosya", temel };
}
const pozitif = (m: string | undefined): number | null => (m?.trim() && Number(m) >= 1 ? Number(m) : null);

/** Tablodaki geçersiz değer (elle bozulmuş) yok sayılır: yedek hiçbir durumda durmaz. */
export function yedekAyariCoz(ham: ReadonlyMap<string, string>, env: NodeJS.ProcessEnv = process.env): YedekAyari {
  const al = (a: YedekAyarAnahtari) => ham.get(a);
  const h = al("backup.time"), g = al("backup.keep_local_days"), t = al("backup.catchup_hours");
  const saat = sec(h === undefined ? null : saatT.safeParse(h), env.TT_YEDEK_SAATLER?.trim() ? saatleriCoz(env.TT_YEDEK_SAATLER).map(saatYaz).join(", ") : null, VARSAYILAN_SAATLER);
  return {
    saat, saatler: saatleriCoz(saat.deger),
    saklaGun: sec(g === undefined ? null : gunT.safeParse(Number(g)), pozitif(env.TT_YEDEK_SAKLA), 7),
    telafiSaat: sec(t === undefined ? null : telafiT.safeParse(Number(t)), pozitif(env.TT_YEDEK_ESKI_SAAT), 12),
  };
}
export const yedekAyari = async (q: Sorgulayici, env: NodeJS.ProcessEnv = process.env): Promise<YedekAyari> => yedekAyariCoz(await hamYedekAyari(q), env);
