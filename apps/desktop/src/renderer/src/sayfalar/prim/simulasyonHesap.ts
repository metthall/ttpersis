/** Simülasyon sekmesinin saf hesabı: değişen değer sayısı ve gerçek ile denemenin mağaza, kişi farkları. */
import type { PrimAyi, PrimOnizleme } from "../../../../shared/api";
import { magazayaGrupla, tabloSatirlari, type PrimTabloSatiri } from "./tabloSuzgec";

/** Kaydedilmeyen deneme. `parametre` null: ayın geçerli kuralları. */
export interface Senaryo { parametre: PrimAyi["parametre"] | null; kotaYuzde: number; magazaKota: Record<number, number> }
export const BOS_SENARYO: Senaryo = { parametre: null, kotaYuzde: 0, magazaKota: {} };

/** İki değer ağacında farklı olan yaprakların sayısı ("1.5" ile "1.50" aynı sayılır). */
export function degisenSayisi(a: unknown, b: unknown): number {
  if (a && b && typeof a === "object" && typeof b === "object") return [...new Set([...Object.keys(a), ...Object.keys(b)])].reduce((t, k) => t + degisenSayisi((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]), 0);
  return a === b || (a !== "" && b !== "" && Number(a) === Number(b)) ? 0 : 1;
}
export const senaryoDegisen = (s: Senaryo, asil: PrimAyi["parametre"]): number => (s.parametre ? degisenSayisi(s.parametre, asil) : 0) + (s.kotaYuzde ? 1 : 0) + Object.keys(s.magazaKota).length;

export interface FarkKisisi { r: PrimTabloSatiri; basari: number | null; gercek: number; deneme: number }
export interface FarkGrubu { anahtar: string; ad: string; magazaId: number | null; yuzde: string | null; denemeYuzde: string | null; gercek: number; deneme: number; kisiler: FarkKisisi[] }
/** Mağaza mağaza fark: toplamlar grubun bütün kişilerinden hesaplanır. */
export function farklar(veri: PrimAyi, s: PrimOnizleme, satirlar: PrimTabloSatiri[] = tabloSatirlari(veri)): FarkGrubu[] {
  const kisi = new Map(s.kisiler.map((k) => [k.personelId, k])), mag = new Map(s.magazalar.map((m) => [m.id, m.yuzde]));
  return magazayaGrupla(satirlar.filter((r) => r.anaSatir), veri).map((g) => {
    const kisiler = g.satirlar.map((r): FarkKisisi => { const y = kisi.get(r.kisi.personelId); return { r, basari: y?.basari ?? null, gercek: r.kisi.sonuc.netKurus, deneme: y?.netKurus ?? r.kisi.sonuc.netKurus }; });
    const kotali = g.magaza !== null && g.magaza.kotaKurus > 0;
    return { anahtar: g.anahtar, ad: g.ad, magazaId: g.magaza?.id ?? null, yuzde: kotali ? g.magaza!.yuzde : null, denemeYuzde: kotali ? (mag.get(g.magaza!.id) ?? null) : null, gercek: kisiler.reduce((t, k) => t + k.gercek, 0), deneme: kisiler.reduce((t, k) => t + k.deneme, 0), kisiler };
  });
}
