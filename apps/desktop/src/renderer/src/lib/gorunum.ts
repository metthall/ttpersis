/**
 * Görünümler: uygulamanın o anki durumunun TEK SEFERLİK fotoğrafı.
 *
 * - "Görünümü kaydet" bütün tabloların (ziyaret edilmiş her modül) sütun düzenini, sıralamasını ve süzgecini
 *   ile çalışılan firma/gösterim seçimini adlandırılmış bir kayda alır. Sonradan yapılan değişiklikler
 *   görünüme kendiliğinden yazılmaz; güncellemek için "Şu anki durumla güncelle" kullanılır.
 * - Görünüm uygulanınca açık tablolar hemen, henüz açılmamış olanlar açıldıklarında bu düzene gelir.
 * - Hangi özelliklerin uygulanacağı (sütun / sıralama / süzgeç / firma) ve "açılışta uygula" Ayarlar'dan düzenlenir.
 * - Depo `localStorage`'dadır (cihaz başına). JSON dışa/içe aktarma ile taşınır; kurulan düzen
 *   `VARSAYILAN_GORUNUMLER`'e eklenerek programın varsayılanı yapılabilir.
 * - "Canlı kayıt" (tabloların son bilinen durumu) yalnız bellektedir; kalıcı değildir.
 */
import { useSyncExternalStore } from "react";

export interface SutunDurumu {
  colId: string;
  hide: boolean;
  width?: number;
  pinned: "left" | "right" | null;
  sort?: "asc" | "desc" | null;
  sortIndex?: number | null;
}

export interface TabloDurumu {
  sutunlar: SutunDurumu[];
  suzgec: Record<string, unknown> | null;
}

export interface Kapsam {
  sutun: boolean;
  siralama: boolean;
  suzgec: boolean;
  firma: boolean;
}

export type GosterimAdi = "sgk" | "kadro";

export interface Gorunum {
  ad: string;
  aciklama: string;
  /** Program açılırken bu görünüm uygulanır (en çok bir görünümde) */
  acilista: boolean;
  kapsam: Kapsam;
  firmaId: number | null;
  gosterim: GosterimAdi | null;
  /** tablo anahtarı → durum */
  tablolar: Record<string, TabloDurumu>;
  olusturma: string;
}

export const TUM_KAPSAM: Kapsam = { sutun: true, siralama: true, suzgec: true, firma: false };

/** Programla gelen hazır görünümler (kullanıcı kurduktan sonra buraya eklenir; aynı adlı kullanıcı kaydı bunu yener). */
export const VARSAYILAN_GORUNUMLER: Gorunum[] = [];

const ANAHTAR = "bordro.gorunumler.v2";
const dinleyiciler = new Set<() => void>();

function gecerli(g: unknown): g is Gorunum {
  if (!g || typeof g !== "object") return false;
  const o = g as Partial<Gorunum>;
  return typeof o.ad === "string" && !!o.ad.trim() && !!o.tablolar && typeof o.tablolar === "object";
}

function tamamla(g: Gorunum): Gorunum {
  return {
    ...g,
    aciklama: g.aciklama ?? "",
    acilista: !!g.acilista,
    kapsam: { ...TUM_KAPSAM, ...(g.kapsam ?? {}) },
    firmaId: typeof g.firmaId === "number" ? g.firmaId : null,
    gosterim: g.gosterim === "sgk" || g.gosterim === "kadro" ? g.gosterim : null,
    olusturma: g.olusturma ?? new Date().toISOString(),
  };
}

function oku(): Gorunum[] {
  try {
    const ham = localStorage.getItem(ANAHTAR);
    if (ham) {
      const l = JSON.parse(ham) as unknown;
      if (Array.isArray(l)) return l.filter(gecerli).map(tamamla);
    }
  } catch { /* bozuk kayıt: boş başla */ }
  return [];
}

let kullanici: Gorunum[] = oku();
let aktif: string | null = null;
let surum = 0;

export interface GorunumOzeti {
  aktif: string | null;
  surum: number;
  gorunumler: Gorunum[];
}
let anlik: GorunumOzeti = { aktif, surum, gorunumler: tumGorunumler() };

function tumGorunumler(): Gorunum[] {
  const adlar = new Set(kullanici.map((g) => g.ad));
  return [...VARSAYILAN_GORUNUMLER.filter((g) => !adlar.has(g.ad)).map(tamamla), ...kullanici];
}

function yayinla(tabloDegisti: boolean, depoyaz: boolean) {
  if (depoyaz) { try { localStorage.setItem(ANAHTAR, JSON.stringify(kullanici)); } catch { /* sessiz */ } }
  if (tabloDegisti) surum += 1;
  anlik = { aktif, surum, gorunumler: tumGorunumler() };
  dinleyiciler.forEach((d) => d());
}

export function useGorunum(): GorunumOzeti {
  return useSyncExternalStore(
    (d) => { dinleyiciler.add(d); return () => dinleyiciler.delete(d); },
    () => anlik,
  );
}

// ─── Canlı kayıt: tabloların bilinen son durumu (bellekte) ────────────────────────────────
const canli = new Map<string, TabloDurumu>();
const varsayilanlar = new Map<string, TabloDurumu>();

/** Tablo ilk açıldığında kod tanımındaki hâli (görünümsüz düzen) bir kez kaydedilir. */
export function tabloVarsayilanKaydet(anahtar: string, d: TabloDurumu) {
  if (!varsayilanlar.has(anahtar)) varsayilanlar.set(anahtar, structuredClone(d));
}
export function tabloCanliOku(anahtar: string): TabloDurumu | undefined { return canli.get(anahtar); }
export function tabloCanliYaz(anahtar: string, d: TabloDurumu) { canli.set(anahtar, d); }

// ─── Firma / gösterim: uygulayıcı (UstCubuk) tüketir ──────────────────────────────────────
export interface CalismaIstegi { firmaId: number | null; gosterim: GosterimAdi | null; firmaUygula: boolean }
let bekleyenCalisma: CalismaIstegi | null = null;
export function bekleyenCalismaAl(): CalismaIstegi | null { return bekleyenCalisma; }
export function bekleyenCalismaTuket() { bekleyenCalisma = null; }

// ─── Birleştirme ─────────────────────────────────────────────────────────────────────────
function sutunBirlestir(cur: SutunDurumu[], src: SutunDurumu[], k: Kapsam): SutunDurumu[] {
  const curMap = new Map(cur.map((c) => [c.colId, c]));
  const srcMap = new Map(src.map((c) => [c.colId, c]));
  const sira = k.sutun ? [...src.map((c) => c.colId), ...cur.filter((c) => !srcMap.has(c.colId)).map((c) => c.colId)] : cur.map((c) => c.colId);
  return sira.map((id) => {
    const c = curMap.get(id);
    const s = srcMap.get(id);
    const yapi = k.sutun ? (s ?? c)! : (c ?? s)!;
    const sirali = k.siralama ? (s ?? c) : (c ?? s);
    return { colId: id, hide: yapi.hide, width: yapi.width, pinned: yapi.pinned, sort: sirali?.sort ?? null, sortIndex: sirali?.sortIndex ?? null };
  });
}

function birlestir(anahtar: string, g: Gorunum | null): TabloDurumu | undefined {
  const def = varsayilanlar.get(anahtar);
  const cur = canli.get(anahtar) ?? def;
  const src = g ? (g.tablolar[anahtar] ?? def) : def;
  if (!src) return cur;
  const k = g ? g.kapsam : TUM_KAPSAM;
  if (!cur) return structuredClone(src);
  return {
    sutunlar: sutunBirlestir(cur.sutunlar, src.sutunlar, k),
    suzgec: k.suzgec ? (src.suzgec ?? null) : cur.suzgec,
  };
}

// ─── İşlemler ────────────────────────────────────────────────────────────────────────────
function benzersizAd(ad: string): string {
  const temel = ad.trim() || "Görünüm";
  const var_ = new Set(tumGorunumler().map((g) => g.ad));
  if (!var_.has(temel)) return temel;
  for (let i = 2; ; i += 1) if (!var_.has(`${temel} ${i}`)) return `${temel} ${i}`;
}

function anlikTablolar(): Record<string, TabloDurumu> {
  const t: Record<string, TabloDurumu> = {};
  for (const [a, d] of canli) t[a] = structuredClone(d);
  return t;
}

/** Şu anki durumun fotoğrafını yeni görünüm olarak kaydeder. */
export function gorunumKaydet(ad: string, calisma: { firmaId: number | null; gosterim: GosterimAdi }): string {
  const yeniAd = benzersizAd(ad);
  kullanici.push({
    ad: yeniAd, aciklama: "", acilista: false, kapsam: { ...TUM_KAPSAM },
    firmaId: calisma.firmaId, gosterim: calisma.gosterim, tablolar: anlikTablolar(), olusturma: new Date().toISOString(),
  });
  aktif = yeniAd;
  yayinla(false, true);
  return yeniAd;
}

function kullaniciKopyasi(ad: string): Gorunum | undefined {
  let g = kullanici.find((x) => x.ad === ad);
  if (!g) {
    const hazir = VARSAYILAN_GORUNUMLER.find((x) => x.ad === ad);
    if (hazir) { g = structuredClone(tamamla(hazir)); kullanici.push(g); }
  }
  return g;
}

/** Görünümü uygular (null: program varsayılanı). */
export function gorunumUygula(ad: string | null) {
  const g = ad === null ? null : tumGorunumler().find((x) => x.ad === ad) ?? null;
  if (ad !== null && !g) return;
  const anahtarlar = new Set([...canli.keys(), ...(g ? Object.keys(g.tablolar) : []), ...varsayilanlar.keys()]);
  for (const a of anahtarlar) {
    const d = birlestir(a, g);
    if (d) canli.set(a, d);
  }
  bekleyenCalisma = g ? { firmaId: g.firmaId, gosterim: g.gosterim, firmaUygula: false /* firma hep "Tüm firmalar": görünüm firmayı geri yüklemez */ } : { firmaId: null, gosterim: null, firmaUygula: false };
  if (!g) bekleyenCalisma = null;
  aktif = ad;
  yayinla(true, false);
}

/** Etkin değil, adı verilen görünümü şu anki durumla yeniden yazar (özellikler ve ad korunur). */
export function gorunumuGuncelle(ad: string, calisma: { firmaId: number | null; gosterim: GosterimAdi }) {
  const g = kullaniciKopyasi(ad);
  if (!g) return;
  g.tablolar = anlikTablolar();
  g.firmaId = calisma.firmaId;
  g.gosterim = calisma.gosterim;
  yayinla(false, true);
}

export type OzellikYamasi = Partial<Pick<Gorunum, "ad" | "aciklama" | "acilista" | "kapsam">>;
export function gorunumOzellikleri(ad: string, yama: OzellikYamasi) {
  const g = kullaniciKopyasi(ad);
  if (!g) return;
  if (yama.ad !== undefined) {
    const yeni = yama.ad.trim();
    if (yeni && yeni !== g.ad && !tumGorunumler().some((x) => x.ad === yeni)) { if (aktif === g.ad) aktif = yeni; g.ad = yeni; }
  }
  if (yama.aciklama !== undefined) g.aciklama = yama.aciklama;
  if (yama.kapsam) g.kapsam = { ...g.kapsam, ...yama.kapsam };
  if (yama.acilista !== undefined) {
    if (yama.acilista) for (const x of kullanici) x.acilista = false;
    g.acilista = yama.acilista;
  }
  yayinla(false, true);
}

export function gorunumSil(ad: string) {
  kullanici = kullanici.filter((g) => g.ad !== ad);
  if (aktif === ad) aktif = null;
  yayinla(false, true);
}

export function gorunumDisaAktar(ad: string): string | null {
  const g = tumGorunumler().find((x) => x.ad === ad);
  return g ? JSON.stringify(g, null, 2) : null;
}

export function gorunumIceAktar(metin: string): string | null {
  try {
    const g = JSON.parse(metin) as unknown;
    if (!gecerli(g)) return null;
    const t = tamamla(g);
    t.ad = benzersizAd(t.ad);
    t.acilista = false;
    kullanici.push(t);
    yayinla(false, true);
    return t.ad;
  } catch {
    return null;
  }
}

// Program açılırken "açılışta uygula" işaretli görünüm
{
  const ac = tumGorunumler().find((g) => g.acilista);
  if (ac) gorunumUygula(ac.ad);
}
