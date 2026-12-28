import { type Havuz } from "@bordro/db-pg";
import { imaGenislet, katalogEsitle } from "../src/yetki/katalog.js";

/** Test rolüne izin verir: rolün hazır grubunu (G_<ROL>) açar; ince taneli anahtarlar `ima` ile eski davranışa uygun genişletilir. */
export async function rolIzinleri(havuz: Havuz, rol: string, izinler: string[]): Promise<void> {
  await katalogEsitle(havuz);
  const g = (await havuz.query<{ id: number }>("INSERT INTO izin_grubu (kod, ad) VALUES ($1, $2) ON CONFLICT (kod) DO UPDATE SET ad = EXCLUDED.ad RETURNING id", [`G_${rol}`, `${rol} (test)`])).rows[0]!.id;
  await havuz.query("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [rol, g]);
  for (const k of imaGenislet(izinler)) await havuz.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1, $2, 'ver') ON CONFLICT DO NOTHING", [g, k]);
}
