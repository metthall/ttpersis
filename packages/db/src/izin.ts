/**
 * İzin ve avans (Faz 5).
 *
 * - Aylık etki: ÜCRETSİZ / RAPOR / DEVAMSIZLIK izinlerinin o aya (ve çalışma aralığına) düşen takvim günleri eksik
 *   gündür; eksik gün varsa prim günü = min(30, fiilî takvim günü − eksik) (Zirve TZ2026: 420/420 satır; ör. 31 çeken
 *   ayda 1 gün ücretsiz izin → 30, Şubat'ta 2 gün → 26). YILLIK ve MAZERET ücretli, düşmez.
 * - Eksik gün nedeni (SGK kodu): RAPOR 01 istirahat, ÜCRETSİZ 21 diğer ücretsiz izin, DEVAMSIZLIK 15, birden
 *   fazla neden 12. Kodlar e-bildirge listesine göre; Zirve eşlemesi doğrulanmadı (AÇIK).
 * - Avans: kesinti_donemi ayının bordrosunda "AVANS KESİNTİSİ" olarak düşülür.
 * - Yıllık izin hakkı (4857 s. İş K. m.53): hizmet yılı 1–5 → 14, 6–14 → 20, 15+ → 26 iş günü; 18 yaş ve altı ile
 *   50 yaş ve üstüne en az 20. Hak her hizmet yılı dolduğunda doğar. Başlangıç: kıdem başlangıcı, yoksa işe giriş.
 * - Yıllık izin gün sayımı: Pazar ve resmi/dini bayram günleri sayılmaz, Cumartesi sayılır (6 günlük çalışma
 *   varsayımı, firma bazlı ayar AÇIK). Dini bayram tarihleri yalnız 2025–2027 için girildi (AÇIK); gün elle düzeltilebilir.
 */
import type { Kayit } from "./kayitlar.js";
import type { YillikIzinDurumu } from "./tipler.js";
import { tatilMi } from "./tatil.js";
import type { Veritabani } from "./veritabani.js";

export { tatilMi };

export const IZIN_TURLERI = ["YILLIK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"] as const;
export type IzinTuru = (typeof IZIN_TURLERI)[number];
export const GUN_DUSEN: ReadonlySet<string> = new Set(["RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"]);
const EKSIK_NEDEN: Record<string, string> = { RAPOR: "01", "ÜCRETSİZ": "21", DEVAMSIZLIK: "15" };
export const AVANS_KESINTISI = "AVANS KESİNTİSİ";

const iki = (n: number) => String(n).padStart(2, "0");
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const gunNo = (t: string) => Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / 86_400_000;
const tarihten = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const ayAraligi = (yil: number, ay: number) => ({ bas: `${yil}-${iki(ay)}-01`, son: `${yil}-${iki(ay)}-${iki(new Date(yil, ay, 0).getDate())}` });

/** Önerilen izin günü: YILLIK için iş günü (Pazar ve tatiller hariç), diğerleri takvim günü. */
export function izinGunuOner(tur: string, baslangic: string, bitis: string): number {
  if (!TARIH.test(baslangic) || !TARIH.test(bitis) || bitis < baslangic) return 0;
  const a = gunNo(baslangic);
  const b = gunNo(bitis);
  if (tur !== "YILLIK") return b - a + 1;
  let n = 0;
  for (let g = a; g <= b; g++) {
    const t = tarihten(g);
    if (new Date(g * 86_400_000).getUTCDay() !== 0 && !tatilMi(t)) n++;
  }
  return n;
}

export interface IzinSatiri {
  id: number;
  personel_id: number;
  tur: IzinTuru;
  baslangic: string;
  bitis: string;
  gun: number;
}

export interface AylikIzin {
  /** Prim gününden düşen takvim günü */
  eksikGun: number;
  /** SGK eksik gün nedeni kodu */
  neden: string | null;
  /** Ayın çalışma aralığındaki takvim günü (giriş/çıkış dahil) */
  fiiliGun: number;
  /** "ÜCRETSİZ 3, YILLIK 5" */
  ozet: string;
}

/** Personelin o aydaki izinleri; çalışma aralığı (giriş–çıkış) ile kesiştirilir. */
export function aylikIzin(vt: Veritabani, p: { id: number; ise_giris: string; isten_cikis: string | null }, yil: number, ay: number): AylikIzin {
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = p.ise_giris > bas ? p.ise_giris : bas;
  const cikis = p.isten_cikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  const izinler = ilk > sonGun ? [] : vt.tum<IzinSatiri>(
    "SELECT * FROM izin WHERE personel_id = :p AND baslangic <= :son AND bitis >= :bas ORDER BY baslangic",
    { p: p.id, bas: ilk, son: sonGun });
  return aylikIzinHesapla(izinler, p, yil, ay);
}

/** Saf hesap: izin satırları verilir (SQLite ve PostgreSQL yolları aynı kuralı kullanır). */
export function aylikIzinHesapla(izinler: IzinSatiri[], p: { ise_giris: string; isten_cikis: string | null }, yil: number, ay: number): AylikIzin {
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = p.ise_giris > bas ? p.ise_giris : bas;
  const cikis = p.isten_cikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  if (ilk > sonGun) return { eksikGun: 0, neden: null, fiiliGun: 0, ozet: "" };
  const fiiliGun = gunNo(sonGun) - gunNo(ilk) + 1;
  const bos: AylikIzin = { eksikGun: 0, neden: null, fiiliGun, ozet: "" };
  if (!izinler.length) return bos;
  const dusen = new Set<number>();
  const nedenler = new Set<string>();
  const toplam = new Map<string, number>();
  for (const i of izinler) {
    const a = Math.max(gunNo(i.baslangic), gunNo(ilk));
    const b = Math.min(gunNo(i.bitis), gunNo(sonGun));
    const takvim = b - a + 1;
    // Ay dışına taşan izinde bu aya düşen kısım (yıllıkta iş günü yeniden sayılır)
    const buAy = i.tur === "YILLIK" ? izinGunuOner("YILLIK", tarihten(a), tarihten(b)) : takvim;
    toplam.set(i.tur, (toplam.get(i.tur) ?? 0) + buAy);
    if (GUN_DUSEN.has(i.tur)) {
      for (let g = a; g <= b; g++) dusen.add(g);
      nedenler.add(EKSIK_NEDEN[i.tur]!);
    }
  }
  return {
    eksikGun: dusen.size,
    neden: nedenler.size > 1 ? "12" : ([...nedenler][0] ?? null),
    fiiliGun,
    ozet: [...toplam.entries()].map(([t, g]) => `${t} ${g}`).join(", "),
  };
}

/** İzinlere göre otomatik prim günü; eksik gün yoksa null (varsayılan kural geçerli). */
export function izinliPrimGunu(i: AylikIzin): number | null {
  return i.eksikGun ? Math.max(0, Math.min(30, i.fiiliGun - i.eksikGun)) : null;
}

/** Kesinti ayına düşen avansların toplamı (kuruş). */
export function aylikAvans(vt: Veritabani, personelId: number, yil: number, ay: number): number {
  return vt.tek<{ t: number | null }>("SELECT sum(tutar_kurus) t FROM avans WHERE personel_id = :p AND kesinti_donemi = :d",
    { p: personelId, d: `${yil}-${iki(ay)}` })?.t ?? 0;
}

/* ---------------- Yıllık izin hakkı ---------------- */


/** Bir hizmet yılı için hak (n = kaçıncı yıl doldu). */
export function yillikIzinHakki(n: number, yas: number | null): number {
  let hak = n <= 5 ? 14 : n < 15 ? 20 : 26;
  if (yas !== null && (yas <= 18 || yas >= 50)) hak = Math.max(hak, 20);
  return hak;
}

export const yildonumu = (t: string, n: number) => {
  const y = Number(t.slice(0, 4)) + n;
  const md = t.slice(5) === "02-29" ? "02-28" : t.slice(5);
  return `${y}-${md}`;
};
export const yasi = (dogum: string | null, tarih: string) => {
  if (!dogum) return null;
  const y = Number(tarih.slice(0, 4)) - Number(dogum.slice(0, 4));
  return tarih.slice(5) < dogum.slice(5) ? y - 1 : y;
};

export function yillikIzinDurumlari(vt: Veritabani, firmaId: number | null, tarih: string, personelId?: number): YillikIzinDurumu[] {
  const ps = vt.tum<{
    id: number; ad: string; soyad: string; ise_giris: string; kidem_baslangic: string | null; hizmet_tarihi: string | null; dogum_tarihi: string | null;
    yillik_izin_devir_gun: number; yillik_izin_devir_tarihi: string | null; firma_kod: string; sube_kod: string | null; lokasyon_ad: string | null;
  }>(`SELECT p.id, p.ad, p.soyad, p.ise_giris, p.kidem_baslangic, p.hizmet_tarihi, p.dogum_tarihi, p.yillik_izin_devir_gun, p.yillik_izin_devir_tarihi,
             f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad
      FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
      WHERE (:f IS NULL OR p.firma_id = :f) AND (p.isten_cikis IS NULL OR p.isten_cikis >= :t)${personelId ? " AND p.id = :p" : ""}
      ORDER BY f.kod, p.ad, p.soyad`, personelId ? { f: firmaId, t: tarih, p: personelId } : { f: firmaId, t: tarih });
  return ps.map((p) => {
    const bas = p.hizmet_tarihi || p.kidem_baslangic || p.ise_giris; // yıllık izin hizmet tarihinden
    const devirT = p.yillik_izin_devir_tarihi;
    let hak = 0;
    let n = 1;
    for (; yildonumu(bas, n) <= tarih; n++) {
      const yd = yildonumu(bas, n);
      if (devirT && yd <= devirT) continue;
      hak += yillikIzinHakki(n, yasi(p.dogum_tarihi, yd));
    }
    const kullanilan = vt.tek<{ g: number | null }>(
      "SELECT sum(gun) g FROM izin WHERE personel_id = :p AND tur = 'YILLIK' AND baslangic <= :t AND baslangic > :d",
      { p: p.id, t: tarih, d: devirT ?? "0000-00-00" })?.g ?? 0;
    const devir = devirT && devirT <= tarih ? p.yillik_izin_devir_gun : 0;
    const sonraki = yildonumu(bas, n);
    return {
      personelId: p.id, ad: p.ad, soyad: p.soyad, firma_kod: p.firma_kod, sube_kod: p.sube_kod, lokasyon_ad: p.lokasyon_ad, baslangic: bas, kidemYili: n - 1, devirGun: devir,
      hakEdilen: hak, kullanilan, kalan: devir + hak - kullanilan,
      sonrakiHakTarihi: sonraki, sonrakiHakGun: yillikIzinHakki(n, yasi(p.dogum_tarihi, sonraki)),
    };
  });
}

/* ---------------- Kayıt kontrolleri ---------------- */

function kilitliAy(vt: Veritabani, personelId: number, bas: string, son: string): string | null {
  const r = vt.tek<{ yil: number; ay: number }>(
    `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN personel p ON p.firma_id = s.firma_id
     WHERE p.id = :p AND d.durum = 'KİLİTLİ' AND printf('%04d-%02d', d.yil, d.ay) BETWEEN :b AND :s LIMIT 1`,
    { p: personelId, b: bas.slice(0, 7), s: son.slice(0, 7) });
  return r ? `${r.ay}/${r.yil}` : null;
}

/**
 * izin / avans eklenirken, güncellenirken ve silinirken çağrılır (ana süreç kayit:* kanalları).
 * Kilitli aya dokunan değişikliği, çakışan izni ve firmaya ait olmayan personeli reddeder.
 */
export function izinAvansKontrol(vt: Veritabani, tablo: "izin" | "avans", firmaId: number | null, kayit: Kayit | null, id?: number): void {
  const eski = id ? vt.tek<Kayit>(`SELECT * FROM ${tablo} WHERE id = :id`, { id }) : undefined;
  if (id && !eski) throw new Error("Kayıt bulunamadı");
  const yeni = { ...(eski ?? {}), ...(kayit ?? {}) };
  const personelId = Number(yeni.personel_id);
  const p = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :p", { p: personelId });
  if (!p) throw new Error("Personel bulunamadı");
  if (firmaId !== null && p.firma_id !== firmaId) throw new Error("Personel bu firmaya ait değil");
  if (eski && Number(eski.personel_id) !== personelId) throw new Error("Kaydın personeli değiştirilemez; silip yeniden ekleyin");

  const araliklar: Array<[string, string]> = [];
  if (tablo === "izin") {
    for (const r of [eski, kayit ? yeni : undefined]) if (r) araliklar.push([String(r.baslangic), String(r.bitis)]);
    if (kayit) {
      const b = String(yeni.baslangic ?? "");
      const s = String(yeni.bitis ?? "");
      if (!TARIH.test(b) || !TARIH.test(s)) throw new Error("İzin başlangıç ve bitiş tarihi gerekli");
      if (s < b) throw new Error("Bitiş tarihi başlangıçtan önce olamaz");
      const cakisan = vt.tek<{ baslangic: string; bitis: string; tur: string }>(
        "SELECT baslangic, bitis, tur FROM izin WHERE personel_id = :p AND baslangic <= :s AND bitis >= :b AND id != :id",
        { p: personelId, b, s, id: id ?? 0 });
      if (cakisan) throw new Error(`Bu tarihlerde başka bir izin var (${cakisan.tur} ${cakisan.baslangic} – ${cakisan.bitis})`);
    }
  } else {
    for (const r of [eski, kayit ? yeni : undefined]) {
      if (r) araliklar.push([`${String(r.kesinti_donemi)}-01`, `${String(r.kesinti_donemi)}-01`]);
    }
    if (kayit && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(yeni.kesinti_donemi ?? ""))) throw new Error("Kesinti ayı geçersiz");
  }
  for (const [b, s] of araliklar) {
    const k = kilitliAy(vt, personelId, b, s);
    if (k) throw new Error(`${k} bordrosu kilitli; bu aya düşen ${tablo === "izin" ? "izin" : "avans"} değiştirilemez (önce kilidi açın).`);
  }
}
