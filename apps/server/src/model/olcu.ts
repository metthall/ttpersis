/**
 * Kayıtlı ölçüler ve kullanıcı fonksiyonları (`olcu_tanimi`). Kaydetmeden önce ölçü diliyle derlenerek denetlenir:
 * bilinmeyen alan/fonksiyon, döngü, yanlış parametre sayısı reddedilir. Tanım kuruma ortaktır; alanlar çağıranın yetkisiyle çözülür.
 */
import type { Havuz } from "@bordro/db-pg";
import type { IzinVarMi, OlcuKutuphanesi, OlcuTanimi, OlcuTanimiGirdi, VeriTuru } from "@bordro/db/veri-modeli";
import { OlcuHatasi, olcuOrtami, gorunurModelTablolari } from "@bordro/db/veri-modeli";
import { buyukHarf, fonksiyonBul, fonksiyonDenetle, olcuDerle } from "@bordro/db/olcu-dili";

interface Satir {
  id: number; firma_id: number | null; tur: "OLCU" | "FONKSIYON"; ad: string; kaynak: string | null; parametreler: string[];
  ifade: string; veri_turu: VeriTuru; aciklama: string | null; guncelleme: Date;
}
const cevir = (r: Satir): OlcuTanimi => ({
  id: Number(r.id), firmaId: r.firma_id === null ? null : Number(r.firma_id), tur: r.tur, ad: r.ad, kaynak: r.kaynak, parametreler: r.parametreler,
  ifade: r.ifade, veriTuru: r.veri_turu, aciklama: r.aciklama, guncelleme: new Date(r.guncelleme).toISOString(),
});

/** Firmada geçerli tanımlar (genel + firmaya özel; aynı adda firmaya özel olan önce gelir ve geçerlidir). */
export async function olcuTanimlari(db: Havuz, firmaId: number | null): Promise<OlcuTanimi[]> {
  const r = await db.query<Satir>(
    "SELECT * FROM olcu_tanimi WHERE firma_id IS NULL OR firma_id = $1 ORDER BY tur, lower(ad), (firma_id IS NULL)", [firmaId ?? -1]);
  const gorulen = new Set<string>();
  return r.rows.map(cevir).filter((t) => {
    const k = `${t.tur}:${buyukHarf(t.ad)}`;
    if (gorulen.has(k)) return false;
    gorulen.add(k);
    return true;
  });
}

export async function olcuKutuphanesi(db: Havuz, firmaId: number | null, haric?: number): Promise<OlcuKutuphanesi> {
  const t = (await olcuTanimlari(db, firmaId)).filter((x) => x.id !== haric);
  return {
    olculer: t.filter((x) => x.tur === "OLCU").map((x) => ({ ad: x.ad, kaynak: x.kaynak, ifade: x.ifade })),
    fonksiyonlar: t.filter((x) => x.tur === "FONKSIYON").map((x) => ({ ad: x.ad, parametreler: x.parametreler, ifade: x.ifade })),
  };
}

/** Kaydetmeden denetler. Hata OlcuHatasi olarak fırlar. */
export function olcuDenetle(g: OlcuTanimiGirdi, kutuphane: OlcuKutuphanesi, izin: IzinVarMi): void {
  const ad = g.ad.trim();
  if (!ad) throw new OlcuHatasi("Ad yazın.");
  if (g.tur === "OLCU") {
    if (/[[\]]/.test(ad)) throw new OlcuHatasi("Ölçü adında [ ] olamaz.");
    if (!gorunurModelTablolari(izin).some((t) => t.olgu && t.id === g.kaynak)) throw new OlcuHatasi("Ölçünün kaynağını seçin.");
    olcuDerle(g.ifade, olcuOrtami(g.kaynak!, { ...kutuphane, olculer: [...kutuphane.olculer, { ad, kaynak: g.kaynak, ifade: g.ifade }] }, undefined, undefined, izin));
  } else {
    if (fonksiyonBul(ad)) throw new OlcuHatasi(`${buyukHarf(ad)} hazır bir fonksiyonun adı.`);
    fonksiyonDenetle({ ad: buyukHarf(ad), parametreler: g.parametreler, ifade: g.ifade },
      olcuOrtami("bordro", { ...kutuphane, fonksiyonlar: [...kutuphane.fonksiyonlar, { ad: buyukHarf(ad), parametreler: g.parametreler, ifade: g.ifade }] }, undefined, undefined, izin));
  }
}
