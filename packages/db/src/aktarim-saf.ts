/**
 * Zirve aktarımı karşılaştırmasının saf mantığı (veritabanına dokunmaz): masaüstü (SQLite) ve sunucu (PostgreSQL) ortak kullanır.
 * Yazma (`aktarimUygula`) her tarafta kendi veritabanıyla yapılır; bu dosya yalnız eşleştirme ve fark bulmayı içerir.
 */
import { sade } from "./ice-alanlar.js";
import type { Kayit } from "./kayitlar.js";
import type { AktarimKisi, AktarimOnizleme, AktarimPersonel, OncekiDonem, ZirveOnizleme } from "./tipler.js";

export type { Kayit };
export const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Zirve'ye göre üzerine yazılan alanlar -> okunur ad */
export const YAZILAN: Record<string, string> = {
  ise_giris: "işe giriş", isten_cikis: "çıkış", cikis_nedeni: "çıkış nedeni", grup: "grup", ucret_kurus: "ücret",
  ucret_tipi: "ücret tipi", ucret_sekli: "ücret şekli", tahakkuk_sekli: "tahakkuk", kanun_no: "kanun",
  sube_id: "şube", lokasyon_id: "çalışma lokasyonu", aktarim_donemi: "aktarım ayı",
  aktarim_devir_kurus: "devir matrahı", aktarim_au_devir_kurus: "A.Ü. devir",
  bes_uygula: "BES", evli: "medeni durum", bes_sekli: "BES şekli", bes_orani: "BES oranı", meslek_kodu: "meslek kodu",
  sicil_no: "sicil no", ise_giris_devir_kurus: "işe giriş devri", ise_giris_au_devir_kurus: "işe giriş A.Ü. devri",
};
/** Yalnız boşsa doldurulan alanlar */
export const BOSSA: Record<string, string> = {
  cinsiyet: "cinsiyet", dogum_tarihi: "doğum tarihi", dogum_yeri: "doğum yeri", kidem_baslangic: "kıdem başlangıcı",
  departman: "departman", gorev: "görev", ogrenim: "öğrenim", telefon: "telefon", adres: "adres", engelli_derece: "engelli derecesi",
  eposta: "e-posta", banka_adi: "banka adı", iban: "IBAN",
};


/** Sütun eşleştirme anahtarı -> güncellenebilen DB YAZILAN alanları */
const ESLESME_YAZILAN: Record<string, string[]> = {
  ise_giris: ["ise_giris"],
  isten_cikis: ["isten_cikis"],
  cikis_nedeni: ["cikis_nedeni"],
  grup: ["grup"],
  ucret: ["ucret_kurus"],
  ucret_tipi: ["ucret_tipi"],
  ucret_sekli: ["ucret_sekli"],
  tahakkuk_sekli: ["tahakkuk_sekli"],
  kanun_no: ["kanun_no"],
  sube_kod: ["sube_id"],
  lokasyon: ["lokasyon_id"],
  bes_uygula: ["bes_uygula"],
  bes_orani: ["bes_sekli", "bes_orani"],
  evli: ["evli"],
  meslek_kodu: ["meslek_kodu"],
  sicil_no: ["sicil_no"],
  ise_giris_devir: ["ise_giris_devir_kurus"],
  ise_giris_au_devir: ["ise_giris_au_devir_kurus"],
  devir_matrah: ["aktarim_donemi", "aktarim_devir_kurus"],
  gv_matrahi: ["aktarim_donemi", "aktarim_devir_kurus"],
  au_devir_matrah: ["aktarim_au_devir_kurus"],
};

export function izinliYazilanlar(p: AktarimPersonel): Set<string> | null {
  if (!p.eslesen_alanlar) return null;
  const set = new Set<string>(["aktarim_donemi"]);
  for (const a of p.eslesen_alanlar) {
    for (const dbAlani of ESLESME_YAZILAN[a] ?? []) set.add(dbAlani);
  }
  return set;
}

export interface SubeKaydi {
  id: number;
  kod: string;
  ad: string;
  isveren_istisna_orani: string;
}

export function subeHaritasiListeden(liste: SubeKaydi[]) {
  const tam = new Map<string, SubeKaydi>();
  const duyarsiz = new Map<string, SubeKaydi>();
  const sayisal = new Map<number, SubeKaydi>();
  const adlar = new Map<string, SubeKaydi>();
  for (const s of liste) {
    tam.set(s.kod, s);
    const k = s.kod.trim().toLocaleLowerCase("tr-TR");
    if (k && !duyarsiz.has(k)) duyarsiz.set(k, s);
    if (/^\d+$/.test(s.kod.trim())) {
      const n = parseInt(s.kod.trim(), 10);
      if (!sayisal.has(n)) sayisal.set(n, s);
    }
    for (const etiket of [s.ad, `${s.kod} ${s.ad}`]) {
      const sa = sade(etiket);
      if (sa && !adlar.has(sa)) adlar.set(sa, s);
    }
  }
  const bul = (kodVeyaAd: string): SubeKaydi | undefined => {
    const ham = String(kodVeyaAd ?? "");
    const kirp = ham.trim();
    if (!kirp) return undefined;
    if (tam.has(ham)) return tam.get(ham);
    if (tam.has(kirp)) return tam.get(kirp);
    const dk = kirp.toLocaleLowerCase("tr-TR");
    if (duyarsiz.has(dk)) return duyarsiz.get(dk);
    if (/^\d+$/.test(kirp)) {
      const n = parseInt(kirp, 10);
      if (sayisal.has(n)) return sayisal.get(n);
    }
    const sa = sade(kirp);
    return sa ? adlar.get(sa) : undefined;
  };
  return { tam, bul };
}

export interface LokasyonKaydi {
  id: number;
  kod: string;
  ad: string;
}

export function kodOneki(deger: string): string | null {
  const m = deger.trim().match(/^(KT|CK)0*(\d+)/i);
  if (m) return `${m[1]!.toUpperCase()}${parseInt(m[2]!, 10)}`;
  const u = deger.trim().toLocaleUpperCase("tr-TR");
  if (u.includes("DEPO")) return "DEPO";
  if (u === "MERKEZ" || u === "MRKZ") return "MRKZ";
  return null;
}

export function lokasyonHaritasiListeden(liste: LokasyonKaydi[], hariciMap: Map<string, { id: number; kod: string; ad: string }> | null) {
  const kodMap = new Map<string, LokasyonKaydi>();
  const onekMap = new Map<string, LokasyonKaydi>();
  const adMap = new Map<string, LokasyonKaydi>();
  for (const l of liste) {
    const sk = sade(l.kod);
    if (sk && !kodMap.has(sk)) kodMap.set(sk, l);
    const ok = kodOneki(l.kod);
    if (ok && !onekMap.has(ok)) onekMap.set(ok, l);
    for (const etiket of [l.ad, `${l.kod} ${l.ad}`]) {
      const sa = sade(etiket);
      if (sa && !adMap.has(sa)) adMap.set(sa, l);
    }
  }
  const bul = (deger: string | null | undefined): { id: number; ad: string } | null => {
    const kirp = String(deger ?? "").trim();
    if (!kirp) return null;
    const sk = sade(kirp);
    const eslesen =
      (hariciMap && sk ? hariciMap.get(sk) : undefined)
      ?? (sk ? kodMap.get(sk) : undefined)
      ?? (() => {
        const ok = kodOneki(kirp);
        return ok ? onekMap.get(ok) : undefined;
      })()
      ?? (sk ? adMap.get(sk) : undefined);
    return eslesen ? { id: eslesen.id, ad: `${eslesen.kod} ${eslesen.ad}` } : null;
  };
  return { bul };
}

/** Zirve satırından personel tablosu değerleri (sube_id hariç). */
export function kartDegerleri(p: AktarimPersonel, baslangic: string, lokasyonId?: number | null): Kayit {
  const bes: Kayit = {};
  if (p.bes_uygula !== undefined) bes.bes_uygula = p.bes_uygula ? 1 : 0;
  if (p.bes_orani) Object.assign(bes, { bes_sekli: "ORAN", bes_orani: p.bes_orani });
  // Medeni durum Zirve'de boşsa kart korunur; meslek kodu boşsa mevcut kod silinmez.
  if (p.evli != null) bes.evli = p.evli ? 1 : 0;
  if (p.meslek_kodu) bes.meslek_kodu = p.meslek_kodu;
  if (p.sicil_no) bes.sicil_no = p.sicil_no;
  if (p.ise_giris_devir_kurus !== undefined) bes.ise_giris_devir_kurus = p.ise_giris_devir_kurus;
  if (p.ise_giris_au_devir_kurus !== undefined) bes.ise_giris_au_devir_kurus = p.ise_giris_au_devir_kurus;
  if (lokasyonId !== undefined && lokasyonId !== null) bes.lokasyon_id = lokasyonId;
  return {
    ...bes,
    ad: p.ad, soyad: p.soyad, tc_kimlik_no: p.tc_kimlik_no, cinsiyet: p.cinsiyet, dogum_tarihi: p.dogum_tarihi,
    dogum_yeri: p.dogum_yeri, ise_giris: p.ise_giris, isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni,
    kidem_baslangic: p.kidem_baslangic, grup: p.grup, ucret_kurus: p.ucret_kurus, ucret_tipi: p.ucret_tipi,
    ucret_sekli: p.ucret_sekli, tahakkuk_sekli: p.tahakkuk_sekli, kanun_no: p.kanun_no, engelli_derece: p.engelli_derece,
    departman: p.departman, gorev: p.gorev, ogrenim: p.ogrenim, telefon: p.telefon, adres: p.adres,
    eposta: p.eposta ?? null, banka_adi: p.banka_adi ?? null, iban: p.iban ?? null,
    aktarim_donemi: baslangic, aktarim_devir_kurus: p.aktarim_devir_kurus, aktarim_au_devir_kurus: p.aktarim_au_devir_kurus,
  };
}

/** Var olan kayda uygulanacak değişiklik (boş = değişiklik yok). */
export function degisiklik(mevcut: Kayit, yeni: Kayit, izinli?: Set<string> | null): Kayit {
  const d: Kayit = {};
  for (const k of Object.keys(YAZILAN)) {
    if (izinli && !izinli.has(k)) continue;
    if (k in yeni && (yeni[k] ?? null) !== (mevcut[k] ?? null)) d[k] = yeni[k] ?? null;
  }
  for (const k of Object.keys(BOSSA)) {
    if ((mevcut[k] == null || mevcut[k] === "") && yeni[k] != null && yeni[k] !== "") d[k] = yeni[k];
  }
  return d;
}

/** Önceki dönemin istihdam_gecmisi değerleri (şube kodu id'ye çevrilir; Zirve'de olmayan alan yazılmaz). */
export function donemDegerleri(d: OncekiDonem, subeId: (kod: string) => number | undefined): Kayit {
  const k: Kayit = {};
  if (d.sube_kod !== undefined) k.sube_id = subeId(d.sube_kod) ?? null;
  if (d.grup !== undefined) k.grup = d.grup;
  if (d.ucret_kurus !== undefined) k.ucret_kurus = d.ucret_kurus;
  if (d.ucret_sekli !== undefined) k.ucret_sekli = d.ucret_sekli;
  if (d.ise_giris_devir_kurus !== undefined) k.ise_giris_devir_kurus = d.ise_giris_devir_kurus;
  if (d.ise_giris_au_devir_kurus !== undefined) k.ise_giris_au_devir_kurus = d.ise_giris_au_devir_kurus;
  return k;
}

/**
 * Zirve'deki önceki dönemlerden DB'de (aynı giriş tarihiyle) olmayanlar ve olup bordro bilgileri (şube/grup/ücret/devir)
 * farklı olanlar.
 */
export function donemFarklariListeden(gecmis: Kayit[], p: AktarimPersonel, subeId: (kod: string) => number | undefined) {
  const var_ = new Map(gecmis.map((g) => [String(g.ise_giris), g]));
  const eksik: OncekiDonem[] = [];
  const guncel: Array<{ id: number; degisiklik: Kayit }> = [];
  for (const d of p.onceki_donemler ?? []) {
    const m = var_.get(d.ise_giris);
    if (!m) {
      eksik.push(d);
      continue;
    }
    const degisiklik = Object.fromEntries(Object.entries(donemDegerleri(d, subeId)).filter(([k, v]) => (m[k] ?? null) !== (v ?? null)));
    if (Object.keys(degisiklik).length) guncel.push({ id: Number(m.id), degisiklik });
  }
  return { eksik, guncel };
}

export function kartBul(kartlar: Kayit[], p: AktarimPersonel, subeId?: number) {
  const adaylar = kartlar.filter(k => k.tc_kimlik_no === p.tc_kimlik_no);
  const ayni = adaylar.find(k => k.sube_id === subeId);
  if (p.cokluSube || adaylar.filter(k => !k.isten_cikis).length > 1) return ayni;
  return adaylar[0];
}

export function aktarimKarsilastirCekirdek(
  subeListe: SubeKaydi[], lokasyonListe: LokasyonKaydi[], hariciMap: Map<string, { id: number; kod: string; ad: string }> | null,
  mevcutlar: Kayit[], gecmisler: Map<number, Kayit[]>, o: ZirveOnizleme,
): AktarimOnizleme {
  const subeler = subeHaritasiListeden(subeListe);
  const lokasyonlar = lokasyonHaritasiListeden(lokasyonListe, hariciMap);
  const personeller: AktarimKisi[] = o.personeller.map((p) => {
    const eslesenLok = p.lokasyon_kod ? lokasyonlar.bul(p.lokasyon_kod) : null;
    const uyarilar = [...p.uyarilar];
    if (p.lokasyon_kod && !eslesenLok) {
      uyarilar.push(`Çalışma lokasyonu bulunamadı: "${p.lokasyon_kod}"`);
    }
    const lokasyon_id = eslesenLok?.id ?? null;
    const lokasyon_ad = eslesenLok?.ad ?? null;

    const m = kartBul(mevcutlar, p, subeler.bul(p.sube_kod)?.id);
    if (!m) return { ...p, uyarilar, lokasyon_id, lokasyon_ad, durum: "YENİ", personelId: null, farklar: [] };

    const eslesenSube = subeler.bul(p.sube_kod);
    const yeni = { ...kartDegerleri(p, o.baslangic, lokasyon_id), sube_id: eslesenSube?.id ?? -1 };
    const farklar = Object.keys(degisiklik(m, yeni, izinliYazilanlar(p))).map((k) => YAZILAN[k] ?? BOSSA[k] ?? k);
    const df = donemFarklariListeden(gecmisler.get(Number(m.id)) ?? [], p, (kod) => subeler.bul(kod)?.id);
    if (df.eksik.length || df.guncel.length) farklar.push("önceki çalışma dönemi");
    return { ...p, uyarilar, lokasyon_id, lokasyon_ad, durum: farklar.length ? "GÜNCELLE" : "AYNI", personelId: Number(m.id), farklar };
  });
  return {
    ...o,
    subeler: o.subeler.map((s) => {
      const m = subeler.bul(s.kod);
      return { ...s, subeId: m?.id ?? null, ad: m?.ad ?? null, mevcutOran: m?.isveren_istisna_orani ?? null };
    }),
    personeller,
  };
}



/* ---------------- "Tüm firmalar" aktarımı: satırın firması ---------------- */
export interface FirmaAdayi { id: number; kod: string; subeler: SubeKaydi[] }
export interface KartOzeti { firmaId: number; ise_giris: string; isten_cikis: string | null }
export interface FirmaKarari { firmaId: number | null; kaynak: string | null; secenekler: Array<{ id: number; kod: string }> }

const kartAydaMi = (k: KartOzeti, donem: string) => k.ise_giris <= `${donem}-31` && (!k.isten_cikis || k.isten_cikis >= `${donem}-01`);

/**
 * Aktarım satırının hangi firmaya yazılacağını bulur; yalnız KESİN olduğunda firma döner, aksi halde seçenekleri verir (tahmin yok):
 * 1) kullanıcı seçtiyse o, 2) şube kodu yalnız bir firmada varsa o, 3) şube kodu birden çok firmada varsa (ya da hiçbirinde yoksa) kişinin
 * dosyadaki son ayda açık kartı olan tek firma, 4) şube hiçbir firmada yoksa kişinin kartı olan tek firma.
 */
export function aktarimFirmasiBul(
  p: { tc_kimlik_no: string; sube_kod: string; son_donem: string }, firmalar: FirmaAdayi[], kartlar: KartOzeti[], atanan?: number,
): FirmaKarari {
  if (atanan !== undefined) {
    const f = firmalar.find((x) => x.id === atanan);
    if (f) return { firmaId: f.id, kaynak: "kullanıcı seçimi", secenekler: [] };
  }
  const subeli = firmalar.filter((f) => subeHaritasiListeden(f.subeler).bul(p.sube_kod));
  if (subeli.length === 1) return { firmaId: subeli[0]!.id, kaynak: "şube eşlemesi", secenekler: [] };
  const havuz = subeli.length > 1 ? subeli : firmalar;
  const havuzKartlari = kartlar.filter((k) => havuz.some((f) => f.id === k.firmaId));
  const acik = [...new Set(havuzKartlari.filter((k) => kartAydaMi(k, p.son_donem)).map((k) => k.firmaId))];
  if (acik.length === 1) return { firmaId: acik[0]!, kaynak: "o ay açık kart", secenekler: [] };
  if (!subeli.length) {
    const var_ = [...new Set(havuzKartlari.map((k) => k.firmaId))];
    if (var_.length === 1) return { firmaId: var_[0]!, kaynak: "kart", secenekler: [] };
  }
  const adaylar = acik.length > 1 ? havuz.filter((f) => acik.includes(f.id)) : havuz;
  return { firmaId: null, kaynak: null, secenekler: adaylar.map((f) => ({ id: f.id, kod: f.kod })) };
}
