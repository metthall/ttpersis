/**
 * Yedek zamanlama kuralları (saf işlevler; test edilir).
 * Sunucu bilgisayarı gece kapalı olabilir: yedek geceye bağlı DEĞİL, mesai içindeki ayarlı saatlerde alınır
 * (TT_YEDEK_SAATLER, varsayılan "12:30,17:30"). Kaçan saat atlanmış sayılmaz: sunucu açıldığında ya da sonradan
 * yedek saati geçmiş ve ondan sonra başarılı yedek yoksa hemen telafi yedeği alınır. Ayrıca son başarılı yedek
 * 12 saatten eskiyse (TT_YEDEK_ESKI_SAAT; 17:30'dan sonra girilenler ertesi sabah açılışta yedeklenir) saat beklenmeden alınır.
 */

export const VARSAYILAN_SAATLER = "12:30,17:30";

export function saatleriCoz(metin: string | undefined): { saat: number; dk: number }[] {
  const ham = (metin?.trim() || VARSAYILAN_SAATLER).split(",").map((s) => s.trim()).filter(Boolean);
  const liste: { saat: number; dk: number }[] = [];
  for (const s of ham) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`TT_YEDEK_SAATLER geçersiz: "${s}" (SS:DD biçiminde, virgülle ayrılmış)`);
    liste.push({ saat: Number(m[1]), dk: Number(m[2]) });
  }
  if (!liste.length) throw new Error("TT_YEDEK_SAATLER boş olamaz");
  return liste.sort((a, b) => a.saat * 60 + a.dk - (b.saat * 60 + b.dk));
}

/** Bugün için geçmiş (≤ simdi) en son yedek saati; yoksa null. */
export function sonGecenSaat(simdi: Date, saatler: { saat: number; dk: number }[]): Date | null {
  let son: Date | null = null;
  for (const s of saatler) {
    const t = new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate(), s.saat, s.dk, 0, 0);
    if (t.getTime() <= simdi.getTime()) son = t;
  }
  return son;
}

export interface Mesai { gunler: Set<number>; bas: { saat: number; dk: number }; bit: { saat: number; dk: number } }

/** TT_MESAI_GUNLERI ("1,2,3,4,5"; 0=Pazar … 6=Cumartesi) ve TT_MESAI_SAATLERI ("08:30-18:00"). Varsayılan: hafta içi 08:30-18:00. */
export function mesaiCoz(gunler: string | undefined, saatler: string | undefined): Mesai {
  const g = new Set<number>();
  for (const x of (gunler?.trim() || "1,2,3,4,5").split(",").map((t) => t.trim()).filter(Boolean)) {
    const n = Number(x);
    if (!Number.isInteger(n) || n < 0 || n > 6) throw new Error(`TT_MESAI_GUNLERI geçersiz: "${x}" (0=Pazar … 6=Cumartesi)`);
    g.add(n);
  }
  if (!g.size) throw new Error("TT_MESAI_GUNLERI boş olamaz");
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(saatler?.trim() || "08:30-18:00");
  if (!m || Number(m[1]) > 23 || Number(m[3]) > 23 || Number(m[2]) > 59 || Number(m[4]) > 59) throw new Error("TT_MESAI_SAATLERI geçersiz (ör. 08:30-18:00)");
  const bas = { saat: Number(m[1]), dk: Number(m[2]) }, bit = { saat: Number(m[3]), dk: Number(m[4]) };
  if (bas.saat * 60 + bas.dk >= bit.saat * 60 + bit.dk) throw new Error("TT_MESAI_SAATLERI: başlangıç bitişten önce olmalı");
  return { gunler: g, bas, bit };
}

export const VARSAYILAN_MESAI: Mesai = mesaiCoz(undefined, undefined);

export type YedekKarari = { al: false } | { al: true; neden: "telafi-eski" | "saat-geldi" | "ilk-yedek" };

/**
 * Şimdi yedek alınmalı mı?
 * - hiç başarılı yedek yok → hemen (ilk-yedek)
 * - son başarılı yedek eskiAralikSaat'ten (varsayılan 12) eski → hemen (telafi-eski; gün/saat fark etmez)
 * - mesai günündeyiz, bugün geçmiş bir yedek saati var ve son başarılı yedek ondan ESKİ → saat-geldi (kaçan saat de dahil)
 */
export function yedekKarari(simdi: Date, sonBasari: Date | null, saatler: { saat: number; dk: number }[], eskiAralikSaat = 12, mesai: Mesai = VARSAYILAN_MESAI): YedekKarari {
  if (!sonBasari) return { al: true, neden: "ilk-yedek" };
  if ((simdi.getTime() - sonBasari.getTime()) / 3_600_000 > eskiAralikSaat) return { al: true, neden: "telafi-eski" };
  if (mesai.gunler.has(simdi.getDay())) {
    const gecen = sonGecenSaat(simdi, saatler);
    if (gecen && sonBasari.getTime() < gecen.getTime()) return { al: true, neden: "saat-geldi" };
  }
  return { al: false };
}

export interface YedekDurum { zaman?: string; sonBasari?: string; tamam?: boolean; hata?: string | null; kopyaVar?: boolean }

/**
 * Yönetici ekranı uyarıları. "Eski yedek" yalnız MESAİ GÜNLERİNE göre hesaplanır: hafta sonu/tatil (mesai dışı gün) yaş uyarısı vermez.
 * Mesai gününde, mesai başlangıcından ve sunucu açılışından sonra graceDk geçtiği halde BUGÜN başarılı yedek yoksa uyarı çıkar
 * (açılışta telafi yedeğine süre tanınır). Başarısız son yedek, sunucu graceDk'dan uzun süredir açıksa her gün uyarılır.
 */
export function yedekUyarilari(d: YedekDurum | null, simdi: Date, sunucuAcilis: Date, opts: { graceDk?: number; mesai?: Mesai } = {}): string[] {
  const graceDk = opts.graceDk ?? 20, mesai = opts.mesai ?? VARSAYILAN_MESAI;
  if (!d) return ["Yedek durum dosyası yok; henüz yedek alınmamış olabilir."];
  const u: string[] = [];
  const acikDk = (simdi.getTime() - sunucuAcilis.getTime()) / 60_000;
  const sonBasari = d.sonBasari ?? (d.tamam ? d.zaman : undefined);
  if (acikDk >= graceDk) {
    if (d.tamam === false) u.push(d.hata ? `Son yedek tamamlanamadı: ${d.hata}` : "Son yedek tamamlanamadı.");
    if (!sonBasari) u.push("Başarılı yedek kaydı yok.");
    else if (mesai.gunler.has(simdi.getDay())) {
      const mesaiBas = new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate(), mesai.bas.saat, mesai.bas.dk + graceDk, 0, 0);
      const gunBasi = new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate(), 0, 0, 0, 0);
      if (simdi.getTime() >= mesaiBas.getTime() && new Date(sonBasari).getTime() < gunBasi.getTime()) u.push("Bugün henüz başarılı yedek alınmadı (son başarılı yedek önceki günlerden).");
    }
  }
  if (d.kopyaVar === false) u.push("İkinci kopya klasörü tanımlı değil.");
  return u;
}
