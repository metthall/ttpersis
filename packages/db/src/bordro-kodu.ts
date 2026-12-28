/**
 * BRD (aylık bordro kodu): Firma kısa kodu - SGK lokasyon (şube) kodu - AAYY - Sicil, örneğin `TT-01-1126-V002`.
 * Aynı kişinin aynı firma/şube/ayda ikinci bordrosu (ay içinde çıkıp yeniden giriş) varsa sona `/2`, üçüncüsünde `/3` eklenir; ilkinde sıra yazılmaz.
 * Kod bordro satırından türetilir, saklanmaz.
 */
export interface BrdGirdisi {
  firmaKod: string;
  subeKod: string;
  yil: number;
  ay: number;
  sicil: string;
  sira: number;
}

const temiz = (s: string) => s.trim().replace(/\s+/g, "").toLocaleUpperCase("tr-TR");

export function bordroKodu(g: BrdGirdisi): string {
  const aayy = `${String(g.ay).padStart(2, "0")}${String(g.yil % 100).padStart(2, "0")}`;
  const kod = [temiz(g.firmaKod), temiz(g.subeKod), aayy, temiz(g.sicil)].join("-");
  return g.sira > 1 ? `${kod}/${g.sira}` : kod;
}

/** Aynı kişi + şube içindeki satırlara, işe giriş sırasına göre 1, 2, … sıra verir. Anahtar = satır anahtarı. */
export function siraAta(satirlar: Array<{ anahtar: string; personelId: number; subeId: number; iseGiris: string }>): Map<string, number> {
  const gruplar = new Map<string, typeof satirlar>();
  for (const s of satirlar) {
    const g = `${s.personelId}|${s.subeId}`;
    gruplar.set(g, [...(gruplar.get(g) ?? []), s]);
  }
  const sira = new Map<string, number>();
  for (const liste of gruplar.values()) {
    [...liste].sort((a, b) => a.iseGiris.localeCompare(b.iseGiris)).forEach((s, i) => sira.set(s.anahtar, i + 1));
  }
  return sira;
}
