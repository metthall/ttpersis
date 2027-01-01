import type { AnaSayfaTuvali, AnaWidgetKutuphaneKaydi, AnaWidgetOgesi } from "../../../../shared/api";
import { tasarimSema, widgetTasarimId } from "../../../../shared/widget-tasarim";
import { tuvalProfili } from "./tuvaller";

export function kutuphaneTemizle(liste: unknown): AnaWidgetKutuphaneKaydi[] {
  if (!Array.isArray(liste)) return [];
  return liste.flatMap((k) => {
    if (!k || typeof k !== "object" || typeof k.id !== "string" || !k.id || k.id.length > 40 || !Number.isInteger(k.w) || k.w < 2 || k.w > 24 || !Number.isInteger(k.h) || k.h < 3 || k.h > 40) return [];
    const p = tasarimSema.safeParse(k.tasarim);
    return p.success ? [{ id: k.id, w: k.w, h: k.h, tasarim: p.data }] : [];
  });
}

/** Her kullanımın yerleşim kimliği farklı, ortak tasarım kimliği aynıdır. */
export function kutuphanedenOge(k: AnaWidgetKutuphaneKaydi): AnaWidgetOgesi {
  return { oid: crypto.randomUUID(), wid: "tasarim", w: k.w, h: k.h,
    ayar: { izgaraSurumu: 2, tasarimId: k.id, baslik: k.tasarim.baslik, tasarim: structuredClone(k.tasarim) } };
}

export function tasarimKullanimlari(id: string, profil: string, ogeler: AnaWidgetOgesi[], tuvaller: AnaSayfaTuvali[]) {
  const listeler = tuvaller.map((t) => t.duzen);
  if (!tuvaller.some((t) => tuvalProfili(t.id) === profil)) listeler.push(ogeler);
  const sayilar = listeler.map((l) => l.filter((o) => o.wid === "tasarim" && widgetTasarimId(o) === id).length);
  return { tuvalSayisi: sayilar.filter((n) => n > 0).length, kartSayisi: sayilar.reduce((a, b) => a + b, 0) };
}
