/**
 * Yedek zamanlama kuralları (saf işlevler; test edilir).
 * Yedek HER GÜN 20:00'de alınır (yönetim sayfası > Ayarlar ya da TT_YEDEK_SAATLER ile değişir; virgülle birden çok saat yazılabilir). Hafta sonu ve mesai ayrımı yoktur.
 * Kaçan saat atlanmış sayılmaz: son yedek saatinden sonra başarılı yedek yoksa (sunucu kapalıydı, yedek başarısız oldu) hemen alınır.
 * Ayrıca sunucu AÇILIRKEN son başarılı yedek 12 saatten (TT_YEDEK_ESKI_SAAT) eskiyse saat beklenmez.
 */

export const VARSAYILAN_SAATLER = "20:00";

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

/** Geçmiş (≤ simdi) en son yedek saati; bugünkü saat henüz gelmediyse dünkü son saat. */
export function sonGecenSaat(simdi: Date, saatler: { saat: number; dk: number }[]): Date {
  const an = (gunFarki: number, s: { saat: number; dk: number }): Date => new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate() + gunFarki, s.saat, s.dk, 0, 0);
  return saatler.map((s) => an(0, s)).filter((t) => t.getTime() <= simdi.getTime()).at(-1) ?? an(-1, saatler.at(-1)!);
}

/** Sıradaki yedek saati (> simdi). */
export function sonrakiSaat(simdi: Date, saatler: { saat: number; dk: number }[]): Date {
  const an = (gun: number, s: { saat: number; dk: number }): Date => new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate() + gun, s.saat, s.dk, 0, 0);
  return saatler.map((s) => an(0, s)).find((t) => t.getTime() > simdi.getTime()) ?? an(1, saatler[0]!);
}

export type YedekKarari = { al: false } | { al: true; neden: "telafi-eski" | "saat-geldi" | "ilk-yedek" };

/**
 * Şimdi yedek alınmalı mı?
 * - hiç başarılı yedek yok → hemen (ilk-yedek)
 * - son başarılı yedek, geçmiş en son yedek saatinden ESKİ → saat-geldi (kaçan saat de dahil)
 * - acilisEskiSaat verildiyse (yalnız sunucu açılırken) ve son başarılı yedek ondan eskiyse → telafi-eski
 */
export function yedekKarari(simdi: Date, sonBasari: Date | null, saatler: { saat: number; dk: number }[], acilisEskiSaat?: number): YedekKarari {
  if (!sonBasari) return { al: true, neden: "ilk-yedek" };
  if (sonBasari.getTime() < sonGecenSaat(simdi, saatler).getTime()) return { al: true, neden: "saat-geldi" };
  if (acilisEskiSaat !== undefined && (simdi.getTime() - sonBasari.getTime()) / 3_600_000 > acilisEskiSaat) return { al: true, neden: "telafi-eski" };
  return { al: false };
}

export interface YedekDurum { zaman?: string; sonBasari?: string; tamam?: boolean; hata?: string | null; kopyaVar?: boolean }

/** Drive kopyalama görevinin (ops/ttpersis.ps1 `_drive-kopya`) yazdığı durum. */
export interface DriveDurum { zaman?: string; sonBasari?: string | null; tamam?: boolean | null; sonYedek?: string | null; adet?: number; hata?: string | null }

/** Drive kopyası bu kadar saat yenilenmezse uyarılır (görev yalnız Drive kullanıcısının oturumu açıkken çalışır). */
const DRIVE_ESKI_SAAT = 48;

/**
 * Yönetici ekranı uyarıları. Zamanı gelen yedek graceDk içinde alınmadıysa ya da son yedek başarısızsa uyarır;
 * sunucu yeni açıldıysa telafi yedeğine aynı süre tanınır.
 */
export function yedekUyarilari(d: YedekDurum | null, simdi: Date, sunucuAcilis: Date, opts: { graceDk?: number; saatler?: { saat: number; dk: number }[]; drive?: DriveDurum | null } = {}): string[] {
  const graceDk = opts.graceDk ?? 20;
  if (!d) return ["Yedek durum dosyası yok; henüz yedek alınmamış olabilir."];
  const u: string[] = [];
  const sonBasari = d.sonBasari ?? (d.tamam ? d.zaman : undefined);
  if ((simdi.getTime() - sunucuAcilis.getTime()) / 60_000 >= graceDk) {
    if (d.tamam === false) u.push(d.hata ? `Son yedek tamamlanamadı: ${d.hata}` : "Son yedek tamamlanamadı.");
    const beklenen = sonGecenSaat(new Date(simdi.getTime() - graceDk * 60_000), opts.saatler ?? saatleriCoz(undefined));
    if (!sonBasari) u.push("Başarılı yedek kaydı yok.");
    else if (new Date(sonBasari).getTime() < beklenen.getTime()) {
      const p2 = (n: number): string => String(n).padStart(2, "0");
      u.push(`Zamanı gelen yedek alınmadı (beklenen: ${p2(beklenen.getDate())}.${p2(beklenen.getMonth() + 1)}.${beklenen.getFullYear()} ${p2(beklenen.getHours())}:${p2(beklenen.getMinutes())}).`);
    }
  }
  if (opts.drive) {
    const son = opts.drive.sonBasari ? new Date(opts.drive.sonBasari).getTime() : NaN;
    if (!(simdi.getTime() - son <= DRIVE_ESKI_SAAT * 3_600_000)) u.push("Yedekler 2 gündür Google Drive'a kopyalanmadı (ayrıntı: yönetim sayfası, Sunucu).");
  } else if (d.kopyaVar === false) u.push("İkinci kopya tanımlı değil; yedekler yalnız sunucu bilgisayarında.");
  return u;
}
