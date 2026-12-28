/** Kimlik bağlamı ve yetki yardımcıları. Her istekte sunucuda hesaplanır; istemciye güvenilmez. */
export interface Kimlik {
  kullaniciId: number;
  kullaniciAdi: string;
  adSoyad: string;
  rol: string;
  izinler: ReadonlySet<string>;
  tumFirmalar: boolean;
  firmalar: ReadonlySet<number>;
  oturumId: number;
  csrf: string;
  parolaDegistirmeli: boolean;
}

export const izinVar = (k: Kimlik, izin: string): boolean => k.izinler.has(izin);
/** Alan "değiştirme" izni (`<alan>.degistir`): yazma için gerekir; görme izni olmadan açık sayılmaz (çözücü). */
export const alanDuzenle = (k: Kimlik, alan: string): boolean => k.izinler.has(`${alan}.degistir`);

export const firmaErisimi = (k: Kimlik, firmaId: number): boolean => k.tumFirmalar || k.firmalar.has(firmaId);

/** SQL için firma süzgeci: null = tüm firmalar, aksi halde izinli firma kimlikleri. */
export const firmaSuzgeci = (k: Kimlik): number[] | null => (k.tumFirmalar ? null : [...k.firmalar]);

/** SQL ekranı gibi firma süzgecini uygulayamayan araçlar: yalnız izin + tüm firmalar yetkisi olanlara. */
export const sqlEkraniErisimi = (k: Kimlik): boolean => izinVar(k, "sql.calistir") && k.tumFirmalar;

export class HttpHatasi extends Error {
  constructor(readonly durum: number, readonly kod: string, mesaj?: string, readonly ek: Record<string, unknown> = {}) {
    super(mesaj ?? kod);
  }
}
