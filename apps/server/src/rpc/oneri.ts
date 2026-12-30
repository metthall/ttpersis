/** Bordro tarafının öneri ekranı (`oneri:*`): modüllerden gelen önerileri listeler, onaylar, reddeder, geri alır. Kurallar: bordro/modul-onerisi.ts. */
import { islem } from "@bordro/db-pg";
import type { ModulOnerisiSatiri, OneriCakismasi } from "@bordro/db/tipler";
import { z } from "zod";
import { geriAl, onayla, oneriListe, reddet } from "../bordro/modul-onerisi.js";
import { HttpHatasi, firmaErisimi } from "../kimlik.js";
import { kilitSahibiMi, kilitYokHatasi } from "../rotalar/kilit.js";
import type { Ctx } from "../sunucu.js";
import { onayOncesiYedekAl } from "../yedek-zamanlayici.js";

const idT = z.number().int().positive();
const donemT = [idT, z.number().int().min(2000).max(2100), z.number().int().min(1).max(12)] as const;
const idlerT = z.array(idT).min(1).max(5000);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const kapi = (c: Ctx, firmaId: number): void => {
  if (!firmaErisimi(c.kimlik!, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const yazmaKapisi = async (c: Ctx, firmaId: number, yil: number, ay: number): Promise<void> => {
  kapi(c, firmaId);
  if (!(await kilitSahibiMi(c.db, c.kimlik!, firmaId, yil, ay))) throw kilitYokHatasi(firmaId, [[yil, ay]]);
};

/** Toplu değişiklikten önce yedek alır; yedek ayarlıysa ve alınamazsa işlem yapılmaz. Dönen metin kullanıcıya gösterilir. */
export async function islemOncesiYedek(c: Ctx): Promise<string> {
  try {
    return (await onayOncesiYedekAl(c.log)).durum === "alindi" ? "İşlem öncesi yedek alındı" : "Yedek ayarlı olmadığı için işlem öncesi yedek alınmadı";
  } catch (e) {
    const suruyor = (e as { yedekKodu?: number }).yedekKodu === 4;
    throw new HttpHatasi(suruyor ? 409 : 503, suruyor ? "yedek-suruyor" : "yedek-alinamadi", (e as Error).message);
  }
}

export const oneriKanallari = {
  async liste(c: Ctx, a: unknown[]): Promise<ModulOnerisiSatiri[]> {
    const [firmaId, yil, ay] = dogrula(z.tuple([...donemT]), a);
    kapi(c, firmaId);
    return oneriListe(c.db, firmaId, yil, ay);
  },
  async onayla(c: Ctx, a: unknown[]): Promise<{ onaylanan: number; toplamKurus: number; cakisan: OneriCakismasi[]; yedek: string }> {
    const [firmaId, yil, ay, idler, ustuneYaz] = dogrula(z.tuple([...donemT, idlerT, z.boolean().nullish()]), a);
    await yazmaKapisi(c, firmaId, yil, ay);
    const yedek = await islemOncesiYedek(c);
    return { ...(await islem(c.db, (q) => onayla(q, firmaId, yil, ay, idler, ustuneYaz ?? false, { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip }))), yedek };
  },
  async reddet(c: Ctx, a: unknown[]): Promise<number> {
    const [firmaId, yil, ay, idler, neden] = dogrula(z.tuple([...donemT, idlerT, z.string().trim().min(1).max(500)]), a);
    kapi(c, firmaId);
    return islem(c.db, (q) => reddet(q, firmaId, yil, ay, idler, neden, { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip }));
  },
  async geriAl(c: Ctx, a: unknown[]): Promise<{ geriAlinan: number; degisen: OneriCakismasi[] }> {
    const [firmaId, yil, ay, idler] = dogrula(z.tuple([...donemT, idlerT]), a);
    await yazmaKapisi(c, firmaId, yil, ay);
    return islem(c.db, (q) => geriAl(q, firmaId, yil, ay, idler, { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip }));
  },
};
