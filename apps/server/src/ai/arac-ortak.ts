/** Asistan araçlarının ortak parçaları: araç tanımı, izinli kanal çağrısı, sonuç sıkıştırma. */
import { veriSuz, type Skill } from "@bordro/ai";
import type { ModelSorgusu } from "@bordro/db/veri-modeli";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { KANALLAR } from "../rotalar/rpc.js";
import type { Ctx } from "../sunucu.js";
import { KANAL_IZIN } from "../yetki/kanal-izin.js";

export interface Arac {
  /** Hangi modülün aracı (araç seçme ekranlarında bu başlıkla gruplanır) */
  modul: string;
  /** Ekrandaki kısa ad */
  etiket: string;
  /** Kaynağın açıldığı modül (moduller.ts kimliği) */
  sayfa: string | null;
  aciklama: string;
  girdi: z.ZodObject;
  yurut(c: Ctx, g: never, skiller: readonly Skill[]): Promise<unknown>;
  /** Araç başarılı olunca ekranda gösterilecek şey. */
  gorsel?(g: never, sonuc?: unknown): Gorsel | null;
}
/** grafik: sohbette çizilir · ekran: Veri Modeli açılır · gorselRapor: Python PNG/PDF kart raporu · etkilesimli: sandboxed HTML+JS UI · dosyaCikti: indirilebilir dosya */
export type Gorsel =
  | { tur: "grafik" | "ekran"; baslik: string; gorunum: string; firmaId: number | null; sorgu: ModelSorgusu }
  | { tur: "gorselRapor"; raporId: string; baslik: string; tema: string; bicim: "png" | "pdf"; dosyaAdi: string; kartSayisi: number }
  | { tur: "etkilesimli"; baslik: string; aciklama?: string; html: string; yukseklik?: number }
  | { tur: "dosyaCikti"; ciktiId: string; baslik: string; bicim: string; dosyaAdi: string; boyut: number; ozet?: string };
export const arac = <S extends z.ZodObject>(a: { modul: string; etiket: string; sayfa: string | null; aciklama: string; girdi: S; yurut(c: Ctx, g: z.infer<S>, skiller: readonly Skill[]): Promise<unknown>; gorsel?(g: z.infer<S>, sonuc?: unknown): Gorsel | null }): Arac => a as unknown as Arac;

/** Kanalı `rpcRotasi` ile aynı izin kapısından geçirerek çağırır. */
export async function kanal<T>(c: Ctx, ad: string, ...a: unknown[]): Promise<T> {
  const izin = KANAL_IZIN[ad];
  if (!izin) throw new HttpHatasi(403, "izin-yok", `Bu kanal için yetki tanımı yok (${ad})`);
  for (const iz of izin.gerek) if (!izinVar(c.kimlik!, iz)) throw new HttpHatasi(403, "izin-yok", `Kullanıcının bu bilgi için izni yok (${iz})`);
  return await KANALLAR[ad]!(c, a) as T;
}

export type Kayit = Record<string, unknown>;
export const tl = (kurus: unknown): string => new Decimal(Number(kurus ?? 0)).div(100).toFixed(2);
/** `{ad: kuruş}` → `{ad: "TL"}`; sıfırlar atılır. */
export const kurusTablosu = (o: unknown): Record<string, string> => Object.fromEntries(Object.entries((o ?? {}) as Record<string, number>).filter(([, v]) => v).map(([k, v]) => [k, tl(v)]));
/** Uzun listeler sütun adları tekrar etmeden gider. */
export function tablo(satirlar: unknown[]): { kolonlar: string[]; satirlar: unknown[][] } {
  const temiz = satirlar.map((s) => veriSuz(s) as Kayit);
  const kolonlar = [...new Set(temiz.flatMap((s) => Object.keys(s)))];
  return { kolonlar, satirlar: temiz.map((s) => kolonlar.map((k) => s[k] ?? null)) };
}
export const kucuk = (v: unknown): string => String(v ?? "").toLocaleLowerCase("tr");
/** İzin yoksa o bilgi olmadan sürdürülür (ör. şube adları). */
export const varsa = <T>(s: Promise<T[]>): Promise<T[]> => s.catch((e) => { if (e instanceof HttpHatasi && e.durum === 403) return []; throw e; });

export const id = z.number().int().positive();
export const yil = z.number().int().min(2000).max(2100), ay = z.number().int().min(1).max(12);
export const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-AA-GG");
export const tutar = z.number().min(0).max(1e10);
export const donem = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("YYYY-AA");
export const firma = id.nullable().describe("null: kullanıcının görebildiği bütün firmalar");
/** Uzun listeleri daraltan ortak girdiler. */
export const daralt = { metin: z.string().max(80).optional().describe("Ad, sicil, mağaza gibi görünen bir bilgiden parça"), personelId: id.optional() };

export const istanbulGunu = (d = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);

export const donemi = (y: number, a: number): string => `${y}-${String(a).padStart(2, "0")}`;
/** Dakika → saat (5 dakika 0.08) */
export const saat = (dk: unknown): number => Math.round((Number(dk ?? 0) / 60) * 100) / 100;

const SINIR = 300;
const nesneMi = (v: unknown): v is Kayit => v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
const KISI_ALANLARI = ["personelId", "personel_id", "kaynakPersonelId"];
function uyar(s: Kayit, g: { metin?: string; personelId?: number }): boolean {
  if (g.personelId && !KISI_ALANLARI.some((k) => Number(s[k]) === g.personelId)) return false;
  const aranan = kucuk(g.metin).split(/\s+/).filter(Boolean);
  if (!aranan.length) return true;
  const m = kucuk(Object.values(s).filter((v) => typeof v === "string" || typeof v === "number").join(" "));
  return aranan.every((x) => m.includes(x));
}
export const suz = <T>(satirlar: readonly T[], g: { metin?: string; personelId?: number } = {}): T[] => satirlar.filter((s) => uyar(s as Kayit, g));
/** Süzülmüş ve sınırlanmış liste; kesildiyse model bunu görür. */
export function liste(satirlar: readonly unknown[], g: { metin?: string; personelId?: number } = {}, sinir = SINIR): Kayit {
  const l = suz(satirlar, g);
  return { toplam: l.length, ...(l.length > sinir ? { gosterilen: sinir, not: "Liste kesildi; metin, kişi, firma ya da dönemle daraltın." } : {}), ...tablo(l.slice(0, sinir)) };
}
/** Nesnenin içindeki satır listelerini sıkıştırır, geri kalanını olduğu gibi bırakır. */
export function derle(v: unknown, g: { metin?: string; personelId?: number } = {}): unknown {
  if (Array.isArray(v)) return v.length && v.every(nesneMi) ? liste(v, g) : v;
  return nesneMi(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, derle(x, g)])) : v;
}
export const atla = (o: object, ...alanlar: string[]): Kayit => Object.fromEntries(Object.entries(o).filter(([k]) => !alanlar.includes(k)));

/** Tek firma isteyen kanalı, firmaId null ise görülebilen her firma için ayrı ayrı çalıştırır (sonuçlar birleşmez). */
export async function firmalarca(c: Ctx, firmaId: number | null, is: (firmaId: number) => Promise<unknown>): Promise<unknown> {
  if (firmaId !== null) return is(firmaId);
  const sonuc: Kayit[] = [];
  for (const f of await kanal<Kayit[]>(c, "kayit:liste", "firma", {}, ["id"])) sonuc.push({ firmaId: Number(f.id), firma: f.kod, sonuc: await is(Number(f.id)) });
  return sonuc;
}
