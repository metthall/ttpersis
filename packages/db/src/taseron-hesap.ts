/**
 * Taşeron hizmet bedeli hesabı (saf fonksiyonlar, DB'ye erişmez): 15 günlük fatura dönemi, gün/saat/sabit fiyat,
 * mesai, KDV ve tevkifat. Para tam sayı kuruş; yuvarlama ROUND_HALF_UP (kuruş).
 * Hesap sözleşme sürümünün parametrelerinden yapılır; kod değişmeden fiyat/kural değişebilir.
 */
import type { TaseronHesapSatiri, TaseronHesapSonucu, TaseronMesaiAyari, TaseronParametreleri, TaseronPuantajGirdisi, TaseronTeklif } from "./tipler.js";

export const VARSAYILAN_TASERON_PARAMETRELERI: TaseronParametreleri = {
  hesapBirimi: "GUN",
  fiyatlarKurus: { A: 0 },
  mesai: { acik: true, esikCikis: "18:00", saatUcretiKurus: 0, yuvarlama: "TAM" },
  haftaSonuCarpan: 1,
  kdvOrani: 20,
  tevkifat: { pay: 9, payda: 10 },
};

/** Ay içinde 1–15 ve 16–ay sonu dönemleri. */
export function faturaDonemi(tarih: string): { bas: string; bit: string } {
  const [y, a, g] = tarih.split("-").map(Number) as [number, number, number];
  const ay = String(a).padStart(2, "0");
  if (g <= 15) return { bas: `${y}-${ay}-01`, bit: `${y}-${ay}-15` };
  const son = new Date(Date.UTC(y, a, 0)).getUTCDate();
  return { bas: `${y}-${ay}-16`, bit: `${y}-${ay}-${String(son).padStart(2, "0")}` };
}

/** Bir ayın iki fatura dönemi. */
export function ayDonemleri(ay: string): { bas: string; bit: string }[] {
  return [faturaDonemi(`${ay}-01`), faturaDonemi(`${ay}-16`)];
}

const dakika = (s: string | null): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Fiyat grubunun geçerli mesai kuralı: grup ayarı varsa varsayılanı alan alan ezer. */
export function etkinMesai(p: TaseronParametreleri, grup?: string): TaseronMesaiAyari {
  const o = grup !== undefined ? p.mesaiGrup?.[grup] : undefined;
  return o ? { ...p.mesai, ...o } : p.mesai;
}

/** Eşikten sonraki çalışma (saat). Çıkış girişten önceyse ertesi güne sarkmış sayılır. */
export function mesaiSaati(giris: string | null, cikis: string | null, p: TaseronParametreleri, grup?: string): number {
  const m = etkinMesai(p, grup);
  if (!m.acik) return 0;
  const esik = dakika(m.esikCikis);
  let c = dakika(cikis);
  const g = dakika(giris);
  if (esik === null || c === null) return 0;
  if (g !== null && c < g) c += 24 * 60;
  const fark = c - esik;
  if (fark <= 0) return 0;
  const saat = fark / 60;
  if (m.yuvarlama === "TAM") return Math.floor(saat + 1e-9);
  if (m.yuvarlama === "YARIM") return Math.floor(saat * 2 + 1e-9) / 2;
  return Math.round(saat * 100) / 100;
}

/** ROUND_HALF_UP (negatif olmayan tutarlar). */
const yuvarla = (x: number) => Math.floor(x + 0.5 + 1e-9);

function haftaSonuMu(tarih: string): boolean {
  const g = new Date(`${tarih}T00:00:00Z`).getUTCDay();
  return g === 0 || g === 6;
}

function birimFiyat(p: TaseronParametreleri, grup: string): number | null {
  const f = p.fiyatlarKurus[grup] ?? p.fiyatlarKurus["*"];
  return f === undefined ? null : f;
}

/** Tek satırın (kişi-gün) gün ve mesai tutarı. */
export function satirTutari(g: TaseronPuantajGirdisi, p: TaseronParametreleri): { gunKurus: number; mesaiSaat: number; mesaiKurus: number } {
  const fiyat = birimFiyat(p, g.grup) ?? 0;
  const carpan = haftaSonuMu(g.tarih) ? p.haftaSonuCarpan : 1;
  let gunKurus = 0;
  if (p.hesapBirimi === "GUN") gunKurus = yuvarla(fiyat * carpan);
  else if (p.hesapBirimi === "SAAT") {
    const gd = dakika(g.giris);
    let cd = dakika(g.cikis);
    if (gd !== null && cd !== null) {
      if (cd < gd) cd += 24 * 60;
      gunKurus = yuvarla((fiyat * (cd - gd) * carpan) / 60);
    }
  }
  const m = etkinMesai(p, g.grup);
  const saat = g.mesaiSaat ?? mesaiSaati(g.giris, g.cikis, p, g.grup);
  // Resmî tatil, yoksa Pazar çarpanı: saat ücreti × çarpan (%100 ek ücret = 2)
  const mesaiCarpan = p.resmiTatiller?.includes(g.tarih) ? (m.tatilCarpan ?? 1) : new Date(`${g.tarih}T00:00:00Z`).getUTCDay() === 0 ? (m.pazarCarpan ?? 1) : 1;
  const mesaiKurus = m.acik ? yuvarla(saat * m.saatUcretiKurus * mesaiCarpan) : 0;
  return { gunKurus, mesaiSaat: m.acik ? saat : 0, mesaiKurus };
}

export function kdvHesapla(matrahKurus: number, p: Pick<TaseronParametreleri, "kdvOrani" | "tevkifat">) {
  const kdvKurus = yuvarla((matrahKurus * p.kdvOrani) / 100);
  const tevkifatKurus = p.tevkifat ? yuvarla((kdvKurus * p.tevkifat.pay) / p.tevkifat.payda) : 0;
  return { kdvKurus, tevkifatKurus, odenecekKurus: matrahKurus + kdvKurus - tevkifatKurus };
}

export function taseronHesapla(girdi: readonly TaseronPuantajGirdisi[], p: TaseronParametreleri): TaseronHesapSonucu {
  const uyarilar: string[] = [];
  const grupSatir = new Map<string, TaseronHesapSatiri>();
  const eksikGrup = new Set<string>();
  const gorulen = new Map<string, number>();
  for (const g of girdi) {
    if (birimFiyat(p, g.grup) === null && p.hesapBirimi !== "AYLIK_SABIT") eksikGrup.add(g.grup);
    const anahtar = `${g.personelId}|${g.yerId ?? g.yer}`;
    const k = `${anahtar}|${g.tarih}`;
    gorulen.set(k, (gorulen.get(k) ?? 0) + 1);
    let s = grupSatir.get(anahtar);
    if (!s) {
      s = { personelId: g.personelId, ad: g.ad, yer: g.yer, grup: g.grup, gun: 0, mesaiSaat: 0, gunTutarKurus: 0, mesaiTutarKurus: 0, toplamKurus: 0 };
      grupSatir.set(anahtar, s);
    }
    const t = satirTutari(g, p);
    s.gun += 1;
    s.mesaiSaat += t.mesaiSaat;
    s.gunTutarKurus += t.gunKurus;
    s.mesaiTutarKurus += t.mesaiKurus;
  }
  if (p.hesapBirimi === "AYLIK_SABIT") {
    // Kişi başına dönem başına bir kez sabit tutar (çalıştığı ilk yerin grubuna göre).
    const kisi = new Set<number>();
    for (const s of grupSatir.values()) {
      if (kisi.has(s.personelId)) { s.gunTutarKurus = 0; continue; }
      kisi.add(s.personelId);
      const f = birimFiyat(p, s.grup);
      if (f === null) eksikGrup.add(s.grup);
      s.gunTutarKurus = f ?? 0;
    }
  }
  for (const g of eksikGrup) uyarilar.push(`"${g}" fiyat grubu için birim fiyat tanımlı değil (0 ₺ sayıldı)`);
  const mukerrer = [...gorulen.values()].filter((n) => n > 1).length;
  if (mukerrer > 0) uyarilar.push(`${mukerrer} kişi-gün aynı yerde birden fazla kez girilmiş (hepsi sayıldı)`);

  const satirlar = [...grupSatir.values()].map((s) => ({ ...s, toplamKurus: s.gunTutarKurus + s.mesaiTutarKurus }))
    .sort((a, b) => a.ad.localeCompare(b.ad, "tr") || a.yer.localeCompare(b.yer, "tr"));
  const gunTutarKurus = satirlar.reduce((t, s) => t + s.gunTutarKurus, 0);
  const mesaiTutarKurus = satirlar.reduce((t, s) => t + s.mesaiTutarKurus, 0);
  const matrahKurus = gunTutarKurus + mesaiTutarKurus;
  return {
    satirlar,
    toplamGun: satirlar.reduce((t, s) => t + s.gun, 0),
    toplamMesaiSaat: satirlar.reduce((t, s) => t + s.mesaiSaat, 0),
    gunTutarKurus, mesaiTutarKurus, matrahKurus,
    ...kdvHesapla(matrahKurus, p),
    uyarilar,
  };
}

/** Parametre JSON'unu doğrular; geçersizse açıklayıcı hata verir. */
export function taseronParametreDogrula(v: unknown): TaseronParametreleri {
  const p = v as Partial<TaseronParametreleri> | null;
  if (!p || typeof p !== "object") throw new Error("Parametreler geçersiz");
  if (!["GUN", "SAAT", "AYLIK_SABIT"].includes(String(p.hesapBirimi))) throw new Error("Hesap birimi geçersiz");
  const fiyat = p.fiyatlarKurus ?? {};
  if (!Object.keys(fiyat).length) throw new Error("En az bir fiyat grubu gerekli");
  for (const [g, k] of Object.entries(fiyat)) {
    if (!g.trim() || !Number.isInteger(k) || k < 0) throw new Error(`"${g}" fiyatı geçersiz (kuruş, tam sayı)`);
  }
  const m = p.mesai;
  const mesaiOk = (x: Partial<TaseronMesaiAyari>, tam: boolean) => {
    if (tam && (typeof x.acik !== "boolean" || !/^\d{1,2}:\d{2}$/.test(String(x.esikCikis)) || !Number.isInteger(x.saatUcretiKurus) || (x.saatUcretiKurus as number) < 0
      || !["YOK", "TAM", "YARIM"].includes(String(x.yuvarlama)))) return false;
    if (x.acik !== undefined && typeof x.acik !== "boolean") return false;
    if (x.esikCikis !== undefined && !/^\d{1,2}:\d{2}$/.test(x.esikCikis)) return false;
    if (x.saatUcretiKurus !== undefined && (!Number.isInteger(x.saatUcretiKurus) || x.saatUcretiKurus < 0)) return false;
    if (x.yuvarlama !== undefined && !["YOK", "TAM", "YARIM"].includes(x.yuvarlama)) return false;
    for (const c of [x.pazarCarpan, x.tatilCarpan]) if (c !== undefined && (typeof c !== "number" || !(c >= 0))) return false;
    return true;
  };
  for (const [g, x] of Object.entries(p.mesaiGrup ?? {})) if (!mesaiOk(x ?? {}, false)) throw new Error(`"${g}" grubunun mesai ayarı geçersiz`);
  for (const t of p.resmiTatiller ?? []) if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t)) throw new Error(`Resmî tatil tarihi geçersiz: ${t}`);
  if (m && !mesaiOk(m, true)) throw new Error("Mesai parametreleri geçersiz");
  if (!m || typeof m.acik !== "boolean" || !/^\d{1,2}:\d{2}$/.test(m.esikCikis) || !Number.isInteger(m.saatUcretiKurus) || m.saatUcretiKurus < 0
    || !["YOK", "TAM", "YARIM"].includes(m.yuvarlama)) throw new Error("Mesai parametreleri geçersiz");
  if (typeof p.haftaSonuCarpan !== "number" || !(p.haftaSonuCarpan >= 0)) throw new Error("Hafta sonu çarpanı geçersiz");
  if (typeof p.kdvOrani !== "number" || p.kdvOrani < 0 || p.kdvOrani > 100) throw new Error("KDV oranı geçersiz");
  if (p.tevkifat !== null && p.tevkifat !== undefined) {
    const t = p.tevkifat;
    if (!Number.isInteger(t.pay) || !Number.isInteger(t.payda) || t.payda <= 0 || t.pay < 0 || t.pay > t.payda) throw new Error("Tevkifat oranı geçersiz");
  }
  if (p.teklif !== undefined && p.teklif !== null) {
    for (const [g, t] of Object.entries(p.teklif)) {
      for (const a of TEKLIF_ALANLARI) if (!Number.isInteger(t?.[a]) || t[a] < 0) throw new Error(`"${g}" teklifinde ${a} geçersiz (kuruş, tam sayı)`);
      if (typeof t.hizmetBedeliYuzde !== "number" || !(t.hizmetBedeliYuzde >= 0 && t.hizmetBedeliYuzde <= 100)) throw new Error(`"${g}" teklifinde hizmet bedeli oranı geçersiz`);
    }
  }
  return { ...(p as TaseronParametreleri), tevkifat: p.tevkifat ?? null };
}

export interface TaseronTeklifSonucu {
  personelToplamKurus: number;
  yasalToplamKurus: number;
  gunlukMaliyetKurus: number;
  hizmetBedeliKurus: number;
  gunlukFaturaKurus: number;
}

/** Teklif dökümünden günlük fatura: (personel + yasal + diğer gider) × (1 + hizmet %). Hizmet bedeli kuruşa ROUND_HALF_UP. */
export function taseronTeklifHesapla(t: TaseronTeklif): TaseronTeklifSonucu {
  const personel = t.netKurus + t.yolKurus + t.yemekKurus + t.kiyafetKurus + t.isgKurus + t.digerPersonelKurus;
  const yasal = t.sgkIsciKurus + t.issizlikIsciKurus + t.gvKurus + t.damgaKurus + t.sgkIsverenKurus + t.issizlikIsverenKurus;
  const maliyet = personel + yasal + t.digerGiderKurus;
  // yüzde ondalıklı olabilir: tam sayı kuruşta yarım yukarı yuvarla
  const hizmet = Math.floor((maliyet * Math.round(t.hizmetBedeliYuzde * 1000) + 50_000) / 100_000);
  return { personelToplamKurus: personel, yasalToplamKurus: yasal, gunlukMaliyetKurus: maliyet, hizmetBedeliKurus: hizmet, gunlukFaturaKurus: maliyet + hizmet };
}

const TEKLIF_ALANLARI = ["netKurus", "yolKurus", "yemekKurus", "kiyafetKurus", "isgKurus", "digerPersonelKurus", "sgkIsciKurus", "issizlikIsciKurus", "gvKurus",
  "damgaKurus", "sgkIsverenKurus", "issizlikIsverenKurus", "digerGiderKurus"] as const;

/** Ad eşleştirme anahtarı: Türkçe büyük harf, aksansız, kelimeler sıralı (Ad Soyad / Soyad Ad fark etmez). */
export function taseronAnahtar(ad: string): string {
  const t = ad.trim().replace(/İ/g, "I").replace(/ı/g, "I").toLocaleUpperCase("tr")
    .replace(/Ş/g, "S").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C").replace(/İ/g, "I");
  return t.split(/\s+/).filter(Boolean).sort().join(" ");
}
