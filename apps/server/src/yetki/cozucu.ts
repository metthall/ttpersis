/**
 * Yetki çözücü: TEK saf fonksiyon (veritabanı, saat, ağ yok). Sunucu (oturum, kanal kapısı) ve ekran (etkin izin + neden) aynısını kullanır.
 * Kural: herhangi bir kaynaktan yasak varsa KAPALI; yoksa en az bir kaynak veriyorsa AÇIK; hiçbiri yoksa KAPALI.
 * Sıra ve kaynak (rol / kişiye özel) önceliği YOKTUR; kişiye özel bir 'ver' yasağı ezmez.
 * Ek kural: "değiştirme" izni (gerektirir) ilgili "görme" izni AÇIK değilse geçerli sayılmaz.
 */
export type Durum = "ver" | "yasakla";
export type Kaynak = "rol" | "kisi";

export interface GrupAtama {
  /** Bu grubun kullanıcıya gelme biçimi: rolünden ya da kişiye özel. */
  kaynak: Kaynak;
  grupKod: string;
  grupAd: string;
  /** Yalnız belirtilen (ver / yasakla) izinler; "belirtmez" yoktur. */
  izinler: ReadonlyArray<{ izin: string; durum: Durum }>;
}

export interface IzinKarari {
  acik: boolean;
  /** Kapalı/açık olmasının nedeni (hangi gruplar). */
  neden: string;
  veren: string[];
  yasaklayan: string[];
}

export interface KatalogOzeti { kod: string; gerektirir?: string | null }

export function izinleriCoz(atamalar: readonly GrupAtama[], katalog: readonly KatalogOzeti[]): Map<string, IzinKarari> {
  const veren = new Map<string, string[]>(), yasak = new Map<string, string[]>();
  const etiket = (a: GrupAtama): string => `${a.grupAd}${a.kaynak === "kisi" ? " (kişiye özel)" : ""}`;
  for (const a of atamalar) {
    for (const { izin, durum } of a.izinler) {
      const m = durum === "ver" ? veren : yasak;
      const l = m.get(izin);
      if (l) { if (!l.includes(etiket(a))) l.push(etiket(a)); } else m.set(izin, [etiket(a)]);
    }
  }
  const sonuc = new Map<string, IzinKarari>();
  const ham = (kod: string): IzinKarari => {
    const v = veren.get(kod) ?? [], y = yasak.get(kod) ?? [];
    if (y.length) return { acik: false, neden: `Yasaklayan grup: ${y.join(", ")}`, veren: v, yasaklayan: y };
    if (v.length) return { acik: true, neden: `Veren grup: ${v.join(", ")}`, veren: v, yasaklayan: y };
    return { acik: false, neden: "Hiçbir grup vermiyor", veren: v, yasaklayan: y };
  };
  for (const m of katalog) sonuc.set(m.kod, ham(m.kod));
  for (const m of katalog) {
    if (!m.gerektirir) continue;
    const k = sonuc.get(m.kod)!;
    if (k.acik && !sonuc.get(m.gerektirir)?.acik) sonuc.set(m.kod, { ...k, acik: false, neden: `"${m.gerektirir}" (görme) açık olmadığı için geçersiz; ${k.neden}` });
  }
  return sonuc;
}

export const acikIzinler = (k: ReadonlyMap<string, IzinKarari>): Set<string> => new Set([...k].filter(([, v]) => v.acik).map(([a]) => a));
