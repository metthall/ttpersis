/** Prim tablosunun süzgeçleri, mağazaya göre gruplama, mağaza içi satış sırası ve önceki aylar (saf hesap). */
import { kisiselYuzde } from "@bordro/motor";
import type { PrimAyi, PrimGecmisAyi, PrimKisiSatiri, PrimMagazaSatiri } from "../../../../shared/api";

/** Aynı süzgeçte seçilenler "veya", farklı süzgeçler "ve" ile birleşir. Boş liste = hepsi. */
export interface PrimSuzgeci { magaza: string[]; bolge: string[]; gorev: string[]; basari: string[]; durum: string[] }
export const BOS_SUZGEC: PrimSuzgeci = { magaza: [], bolge: [], gorev: [], basari: [], durum: [] };
export const BASARI_BANTLARI = [["100", "Kotasını tutturan (%100 ve üstü)"], ["80", "%80 ile %99 arası"], ["0", "%80'in altı"], ["yok", "Kişisel kotası olmayan"]] as const;
export const DURUMLAR = [["primli", "Primi olan"], ["primsiz", "Primi olmayan"], ["elle", "Elle değişen"], ["uyari", "Girdisi eksik"], ["borclu", "Sayım borcu olan"]] as const;

export type PrimSatirBloku = "MKD" | "SATIS" | "IADE";
export type PrimMkdGorevi = "MUDUR" | "KASA" | "DEPO";
export type PrimRozeti = "M" | "K" | "D" | "M/S" | "K/S" | "D/S";
/** Mağaza içi satış sıralamasına yalnız bu tutarın üzerindeki net satışlar girer (10.000 TL). */
export const SIRALAMA_ALT_SINIR_KURUS = 1_000_000;

/** Tablo satırı: mağaza grubu içinde 3 blok (MKD → Satış → Diğer Mağaza İadesi). */
export interface PrimTabloSatiri {
  satirId: string;
  blok: PrimSatirBloku;
  mkdGorev: PrimMkdGorevi | null;
  rozet: PrimRozeti | null;
  anaSatir: boolean;
  satirSayisi: number;
  satirNetKurus: number;
  magazaSatisSatiri: PrimKisiSatiri["sonuc"]["satirlar"][number] | null;
  magazaMudurSatiri: PrimKisiSatiri["sonuc"]["satirlar"][number] | null;
  magazaKasaKurus: number;
  magazaBelgeKurus: number;
  kisi: PrimKisiSatiri;
  /** Satırın mağazası (null: bölge müdürleri veya eşleşmemişler) */
  yer: number | null;
  magazalar: string[];
  bolgeler: string[];
  satisKurus: number;
  kotaKurus: number;
  kotaliSatisKurus: number;
  /** Satırın mağazasındaki (veya genel) net satış ÷ kota; kota yoksa null */
  basari: number | null;
  sira: number | null;
  siraKisi: number;
  magazaYuzde: number | null;
}

const adaGore = (a: string, b: string) => a.localeCompare(b, "tr");
const MKD_SIRASI: Record<PrimMkdGorevi, number> = { MUDUR: 0, KASA: 1, DEPO: 2 };
const BLOK_SIRASI: Record<PrimSatirBloku, number> = { MKD: 0, SATIS: 1, IADE: 2 };
const SATIS_TURU = new Set(["SATIS", "VALMENTI", "KOTASIZ", "ROTASYON", "KENDI", "CADIR"]);
const MKD_TURU = new Set(["MUDUR", "KASA_DEPO", "BELGE"]);

function mkdGorevMi(g: string): g is PrimMkdGorevi {
  return g === "MUDUR" || g === "KASA" || g === "DEPO";
}

function rozetBul(kisi: PrimKisiSatiri, magazaId: number | null, zorunluRol?: PrimMkdGorevi | null): PrimRozeti | null {
  let rol: PrimMkdGorevi | null = zorunluRol ?? null;
  if (!rol) {
    const yerel = magazaId !== null
      ? kisi.gorevler.filter((g) => g.magazaId === magazaId && mkdGorevMi(g.gorev)).map((g) => g.gorev as PrimMkdGorevi)
      : [];
    const kaynak = yerel.length
      ? yerel
      : kisi.gorevler.filter((g) => mkdGorevMi(g.gorev)).map((g) => g.gorev as PrimMkdGorevi);
    if (kaynak.length) rol = [...kaynak].sort((a, b) => MKD_SIRASI[a] - MKD_SIRASI[b])[0] ?? null;
  }
  if (!rol) return null;
  const kotali = kisi.magazalar.some((m) => m.kotaKurus > 0);
  if (rol === "MUDUR") return kotali ? "M/S" : "M";
  if (rol === "KASA") return kotali ? "K/S" : "K";
  return kotali ? "D/S" : "D";
}

/** Mağaza → o mağazada 10.000 TL üzeri net satışı olanların sırası (1 en yüksek; eşit satış aynı sırayı alır). */
export function magazaSiralari(veri: Pick<PrimAyi, "kisiler">): Map<number, Map<number, number>> {
  const h = new Map<number, Array<[number, number]>>();
  const ekle = (id: number, p: number, net: number) => {
    if (net <= SIRALAMA_ALT_SINIR_KURUS) return;
    const l = h.get(id) ?? [];
    if (!l.some(([pid]) => pid === p)) l.push([p, net]);
    h.set(id, l);
  };
  for (const k of veri.kisiler) {
    if (k.gorevler.some((g) => g.gorev === "BOLGE")) continue;
    for (const m of k.magazalar) ekle(m.magazaId, k.personelId, m.netKurus);
  }
  return new Map([...h].map(([id, l]) => [id, new Map(l.map(([p, net]) => [p, 1 + l.filter(([, x]) => x > net).length]))]));
}

export function tabloSatirlari(veri: PrimAyi): PrimTabloSatiri[] {
  const mag = new Map(veri.magazalar.map((m) => [m.id, m])), siralar = magazaSiralari(veri);
  const sonuc: PrimTabloSatiri[] = [];
  for (const kisi of veri.kisiler) {
    const bolgeMi = kisi.gorevler.some((g) => g.gorev === "BOLGE");
    const kadroMagazaIdler = new Set(kisi.gorevler.filter((g) => g.gorev !== "BOLGE" && g.magazaId !== null).map((g) => g.magazaId!));
    const sonucSatirlari = kisi.sonuc.satirlar ?? [];
    const kotali = kisi.magazalar.filter((m) => m.kotaKurus > 0);
    const bolgeAdlari = (mObj: PrimMagazaSatiri | undefined) => [...new Set([
      ...(bolgeMi ? kisi.gorevler.filter((g) => g.gorev === "BOLGE").map((g) => g.bolge) : []),
      ...(mObj?.bolge ? [mObj.bolge] : []),
    ].filter((b): b is string => !!b))];

    type HamSatir = {
      blok: PrimSatirBloku;
      mkdGorev: PrimMkdGorevi | null;
      yer: number | null;
      satisKurus: number;
      kotaKurus: number;
      kotaliSatisKurus: number;
      hamPrimKurus: number;
    };
    const hamlar: HamSatir[] = [];

    // 1) MKD bloğu: kişinin MUDUR / KASA / DEPO görevi olan her mağaza için ayrı başlık satırı
    const mkdMap = new Map<number, PrimMkdGorevi>();
    for (const g of kisi.gorevler) {
      if (!mkdGorevMi(g.gorev) || g.magazaId === null || !mag.has(g.magazaId)) continue;
      const onceki = mkdMap.get(g.magazaId);
      if (!onceki || MKD_SIRASI[g.gorev] < MKD_SIRASI[onceki]) mkdMap.set(g.magazaId, g.gorev);
    }
    for (const [mid, mkdGorev] of mkdMap) {
      const hamPrimKurus = sonucSatirlari.filter((x) => x.magazaId === mid && MKD_TURU.has(x.tur)).reduce((t, x) => t + x.kurus, 0);
      hamlar.push({ blok: "MKD", mkdGorev, yer: mid, satisKurus: 0, kotaKurus: 0, kotaliSatisKurus: 0, hamPrimKurus });
    }

    // 2) Satış ve 3) Diğer mağaza iadesi blokları
    const eklenenSatisMag = new Set<number>();
    for (const km of kisi.magazalar) {
      if (!mag.has(km.magazaId)) continue;
      eklenenSatisMag.add(km.magazaId);
      if (km.netKurus < 0 && km.kotaKurus === 0 && !kadroMagazaIdler.has(km.magazaId)) {
        hamlar.push({ blok: "IADE", mkdGorev: null, yer: km.magazaId, satisKurus: km.netKurus, kotaKurus: 0, kotaliSatisKurus: 0, hamPrimKurus: 0 });
      } else {
        const hamPrimKurus = sonucSatirlari.filter((x) => x.magazaId === km.magazaId && SATIS_TURU.has(x.tur)).reduce((t, x) => t + x.kurus, 0);
        hamlar.push({
          blok: "SATIS", mkdGorev: null, yer: km.magazaId,
          satisKurus: km.netKurus, kotaKurus: km.kotaKurus, kotaliSatisKurus: km.kotaKurus > 0 ? km.netKurus : 0, hamPrimKurus,
        });
      }
    }
    // Satış görevi olup henüz satışı/kotası olmayan kişiler
    for (const g of kisi.gorevler) {
      if (g.gorev === "SATIS" && g.magazaId !== null && mag.has(g.magazaId) && !eklenenSatisMag.has(g.magazaId)) {
        eklenenSatisMag.add(g.magazaId);
        const hamPrimKurus = sonucSatirlari.filter((x) => x.magazaId === g.magazaId && SATIS_TURU.has(x.tur)).reduce((t, x) => t + x.kurus, 0);
        hamlar.push({ blok: "SATIS", mkdGorev: null, yer: g.magazaId, satisKurus: 0, kotaKurus: 0, kotaliSatisKurus: 0, hamPrimKurus });
      }
    }

    // Hiç satır üretilmediyse bölge müdürü ya da eşleşmemiş kişi olarak tek satır
    if (!hamlar.length) {
      const genelMkd = kisi.gorevler.filter((g) => mkdGorevMi(g.gorev)).map((g) => g.gorev as PrimMkdGorevi).sort((a, b) => MKD_SIRASI[a] - MKD_SIRASI[b])[0] ?? null;
      hamlar.push({
        blok: genelMkd ? "MKD" : "SATIS",
        mkdGorev: genelMkd,
        yer: null,
        satisKurus: kisi.magazalar.reduce((t, m) => t + m.netKurus, 0),
        kotaKurus: kotali.reduce((t, m) => t + m.kotaKurus, 0),
        kotaliSatisKurus: kotali.reduce((t, m) => t + m.netKurus, 0),
        hamPrimKurus: kisi.sonuc.netKurus,
      });
    }

    // Birincil satır: ilk MKD satırı > kadro mağazasındaki SATIS satırı > en yüksek satışlı SATIS satırı > ilk satır
    let anaIdx = hamlar.findIndex((h) => h.blok === "MKD");
    if (anaIdx < 0) anaIdx = hamlar.findIndex((h) => h.blok === "SATIS" && h.yer !== null && kadroMagazaIdler.has(h.yer));
    if (anaIdx < 0) {
      let enIyi = -1;
      hamlar.forEach((h, i) => {
        if (h.blok !== "SATIS") return;
        if (enIyi < 0 || h.satisKurus > hamlar[enIyi]!.satisKurus || (h.satisKurus === hamlar[enIyi]!.satisKurus && h.kotaKurus > hamlar[enIyi]!.kotaKurus)) enIyi = i;
      });
      anaIdx = enIyi >= 0 ? enIyi : 0;
    }

    const ikincilToplam = hamlar.reduce((t, h, i) => (i === anaIdx ? t : t + h.hamPrimKurus), 0);

    hamlar.forEach((h, i) => {
      const mObj = h.yer !== null ? mag.get(h.yer) : undefined;
      const anaSatir = i === anaIdx;
      const basari = h.kotaKurus > 0 ? kisiselYuzde(h.kotaliSatisKurus, h.kotaKurus).toNumber() : null;
      const magazaSatisSatiri = h.blok === "SATIS" && h.yer !== null ? (sonucSatirlari.find((x) => x.magazaId === h.yer && x.kuralCarpan !== null && x.tur !== "MUDUR") ?? null) : null;
      const magazaMudurSatiri = h.blok === "MKD" && h.yer !== null ? (sonucSatirlari.find((x) => x.magazaId === h.yer && x.tur === "MUDUR") ?? null) : null;
      const magazaKasaKurus = h.blok === "MKD" && h.yer !== null ? sonucSatirlari.filter((x) => x.magazaId === h.yer && x.tur === "KASA_DEPO").reduce((t, x) => t + x.kurus, 0) : 0;
      const magazaBelgeKurus = h.blok === "MKD" && h.yer !== null ? sonucSatirlari.filter((x) => x.magazaId === h.yer && x.tur === "BELGE").reduce((t, x) => t + x.kurus, 0) : 0;
      const satirNetKurus = anaSatir ? kisi.sonuc.netKurus - ikincilToplam : h.hamPrimKurus;
      const sirada = h.blok === "SATIS" && !bolgeMi && h.yer !== null ? siralar.get(h.yer) : undefined;
      const sira = sirada?.get(kisi.personelId) ?? null;
      const rozet = h.blok === "MKD" ? rozetBul(kisi, h.yer, h.mkdGorev) : null;
      sonuc.push({
        satirId: `${kisi.personelId}:${h.yer ?? "yok"}:${h.blok.toLowerCase()}`,
        blok: h.blok,
        mkdGorev: h.mkdGorev,
        rozet,
        anaSatir,
        satirSayisi: hamlar.length,
        satirNetKurus,
        magazaSatisSatiri,
        magazaMudurSatiri,
        magazaKasaKurus,
        magazaBelgeKurus,
        kisi,
        yer: h.yer,
        magazalar: mObj ? [mObj.ad] : [],
        bolgeler: bolgeAdlari(mObj),
        satisKurus: h.satisKurus,
        kotaKurus: h.kotaKurus,
        kotaliSatisKurus: h.kotaliSatisKurus,
        basari,
        sira,
        siraKisi: sira !== null ? (sirada?.size ?? 0) : 0,
        magazaYuzde: mObj?.kotaKurus ? Number(mObj.yuzde) : null,
      });
    });
  }
  return sonuc;
}

const bant = (b: number | null) => (b === null ? "yok" : b >= 1 ? "100" : b >= 0.8 ? "80" : "0");
const durumda = (k: PrimKisiSatiri, d: string) => (d === "primli" ? k.sonuc.toplamKurus > 0 : d === "primsiz" ? k.sonuc.toplamKurus <= 0 : d === "elle" ? k.degisiklikler.length > 0 : d === "uyari" ? k.sonuc.uyarilar.length > 0 : k.sayimBorcKurus > 0);
export function suz(l: PrimTabloSatiri[], s: PrimSuzgeci): PrimTabloSatiri[] {
  return l.filter((r) => (!s.magaza.length || (r.yer !== null && s.magaza.includes(String(r.yer))))
    && (!s.bolge.length || r.bolgeler.some((b) => s.bolge.includes(b)))
    && (!s.gorev.length || r.kisi.gorevler.some((g) => s.gorev.includes(g.gorev)))
    && (!s.basari.length || s.basari.includes(bant(r.basari)))
    && (!s.durum.length || s.durum.some((d) => durumda(r.kisi, d))));
}
/** Bölge değişince seçili mağazalardan bölge dışında kalanlar düşer. */
export function bolgeSec(s: PrimSuzgeci, bolge: string[], veri: Pick<PrimAyi, "magazalar">): PrimSuzgeci {
  return { ...s, bolge, magaza: bolge.length ? s.magaza.filter((id) => bolge.includes(veri.magazalar.find((m) => String(m.id) === id)?.bolge ?? "")) : s.magaza };
}
export const bolgeMagazalari = (veri: Pick<PrimAyi, "magazalar">, bolge: string[]) => veri.magazalar.filter((m) => !bolge.length || bolge.includes(m.bolge ?? "")).sort((a, b) => adaGore(a.ad, b.ad));

/** Mağaza başlığı ve altındaki kişiler. `magaza` null: bölge müdürleri ya da mağazası bilinmeyenler. */
export interface TabloGrubu { anahtar: string; ad: string; magaza: PrimMagazaSatiri | null; satirlar: PrimTabloSatiri[]; netKurus: number; saticiSayisi: number; mudursuz: boolean }
/** Kişileri mağazaya göre gruplar: MKD (Müdür → Kasa → Depo) → Satış (10.000 TL üstü sırayla) → Diğer Mağaza İadeleri. */
export function magazayaGrupla(l: PrimTabloSatiri[], veri: Pick<PrimAyi, "magazalar">): TabloGrubu[] {
  const mag = new Map(veri.magazalar.map((m) => [m.id, m])), h = new Map<string, TabloGrubu>();
  for (const r of l) {
    const magaza = r.yer === null ? null : (mag.get(r.yer) ?? null), bolge = !magaza && r.kisi.gorevler.some((g) => g.gorev === "BOLGE");
    const anahtar = magaza ? `m${magaza.id}` : bolge ? "bolge" : "yok";
    let g = h.get(anahtar);
    if (!g) h.set(anahtar, (g = { anahtar, ad: magaza?.ad ?? (bolge ? "Bölge müdürleri" : "Mağazası belli olmayanlar"), magaza, satirlar: [], netKurus: 0, saticiSayisi: 0, mudursuz: false }));
    g.satirlar.push(r); g.netKurus += r.satirNetKurus;
    if (r.blok === "SATIS" && r.sira !== null) g.saticiSayisi++;
  }
  for (const g of h.values()) {
    g.satirlar.sort((a, b) => {
      const bf = BLOK_SIRASI[a.blok] - BLOK_SIRASI[b.blok];
      if (bf) return bf;
      if (a.blok === "MKD") return (MKD_SIRASI[a.mkdGorev ?? "DEPO"] ?? 9) - (MKD_SIRASI[b.mkdGorev ?? "DEPO"] ?? 9) || adaGore(a.kisi.adSoyad, b.kisi.adSoyad);
      if (a.blok === "SATIS") return (a.sira ?? 1e6) - (b.sira ?? 1e6) || b.satisKurus - a.satisKurus || adaGore(a.kisi.adSoyad, b.kisi.adSoyad);
      return a.satisKurus - b.satisKurus || adaGore(a.kisi.adSoyad, b.kisi.adSoyad);
    });
    g.mudursuz = !!g.magaza && g.magaza.tur !== "CADIR" && !g.magaza.franchise && !/online/i.test(g.magaza.ad) && !g.satirlar.some((r) => r.blok === "MKD" && r.mkdGorev === "MUDUR");
  }
  const yer = (g: TabloGrubu) => (g.magaza ? 0 : g.anahtar === "bolge" ? 1 : 2);
  return [...h.values()].sort((a, b) => yer(a) - yer(b) || adaGore(a.ad, b.ad));
}
/** Sıralanmış satırları gruplarına toplar: başlık satırları kendi aralarında, kişiler grubun içinde sıralama düzenini korur. Başlığı süzülmüş grup sonda kalır. */
export function grupDuzeni<T>(l: T[], bilgi: (x: T) => { grup: string; baslik: boolean }): T[] {
  const h = new Map<string, T[]>();
  for (const x of l) { const b = bilgi(x); if (b.baslik) h.set(b.grup, [x]); }
  for (const x of l) { const b = bilgi(x); if (b.baslik) continue; const v = h.get(b.grup); if (v) v.push(x); else h.set(b.grup, [x]); }
  return [...h.values()].flat();
}

/** `kayit` null: o ayın kaydı yok (tahmin edilmez). */
export interface GecmisAy { donem: string; kayit: PrimGecmisAyi | null }
/** Seçili aydan önceki son `adet` ay, yeniden eskiye. */
export const oncekiDonemler = (yil: number, ay: number, adet = 3): string[] => Array.from({ length: adet }, (_, i) => { const t = new Date(Date.UTC(yil, ay - 2 - i, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`; });
export type PrimGecmisi = ReadonlyMap<string, readonly PrimGecmisAyi[]>;
export function gecmisHaritasi(l: PrimGecmisAyi[]): PrimGecmisi {
  const h = new Map<string, PrimGecmisAyi[]>();
  for (const x of l) h.set(x.sicil, [...(h.get(x.sicil) ?? []), x]);
  return h;
}
export const sonAylar = (g: PrimGecmisi, sicil: string, yil: number, ay: number): GecmisAy[] => oncekiDonemler(yil, ay).map((donem) => ({ donem, kayit: (sicil && g.get(sicil)?.find((x) => x.donem === donem)) || null }));
