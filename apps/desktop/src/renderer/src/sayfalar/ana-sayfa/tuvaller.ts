import type { AnaSayfaTuvali, AnaWidgetOgesi } from "../../../../shared/api";

export const tuvalProfili = (id: string) => `tuval:${id}`;

/** Başka sekmede değişen ilgisiz tuvalleri eski kopyayla ezmemek için yalnız değişenleri gönder. */
export function degisenTuvaller(tuvaller: readonly AnaSayfaTuvali[], kayitli: ReadonlyMap<string, string>): AnaSayfaTuvali[] {
  return tuvaller.filter((t) => kayitli.get(t.id) !== JSON.stringify(t));
}

/** Geçişte ve kayıtta aktif tuvalin en son halini sakla; boş düzen de geçerli bir tuvaldir. */
export function tuvallerGuncelle(
  tuvaller: readonly AnaSayfaTuvali[], profil: string, duzen: AnaWidgetOgesi[], notMetin: string,
): AnaSayfaTuvali[] {
  return tuvaller.map((t) => tuvalProfili(t.id) === profil ? { ...t, duzen, notMetin } : t);
}
