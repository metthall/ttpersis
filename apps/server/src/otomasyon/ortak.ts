/** Otomasyonun ortak parçaları: akışın çalıştığı kimlik, kanal çağrısı, firma kapsamı. */
import type { Deger, Oge } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import { firmaErisimi, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import { KANALLAR } from "../rotalar/rpc.js";
import type { Ctx } from "../sunucu.js";
import { KANAL_IZIN } from "../yetki/kanal-izin.js";
import { acikIzinKumesi } from "../yetki/servis.js";

/** Bir akış adımının çalıştığı ortam: `c.kimlik` akışın sahibi (denemede deneyen, onaylı eylemde onaylayan). */
export interface Ortam {
  c: Ctx;
  /** Akışın firması; null: kimliğin eriştiği bütün firmalar */
  akisFirma: number | null;
  bugun: string;
}

/** Oturum olmadan kimlik (akış arka planda çalışır). Etkin değilse null. */
export async function kullaniciKimligi(db: Havuz, id: number | null): Promise<Kimlik | null> {
  if (id === null) return null;
  const s = (await db.query<{ kullanici_adi: string; ad_soyad: string; rol_kod: string; tum_firmalar: boolean; firmalar: number[] }>(
    `SELECT kullanici_adi, ad_soyad, rol_kod, tum_firmalar, COALESCE((SELECT array_agg(firma_id) FROM kullanici_firma WHERE kullanici_id = k.id), '{}') AS firmalar
       FROM kullanici k WHERE id = $1 AND aktif`, [id])).rows[0];
  if (!s) return null;
  return {
    kullaniciId: id, kullaniciAdi: s.kullanici_adi, adSoyad: s.ad_soyad, rol: s.rol_kod, izinler: await acikIzinKumesi(db, id),
    tumFirmalar: s.tum_firmalar, firmalar: new Set(s.firmalar.map(Number)), oturumId: 0, csrf: "", parolaDegistirmeli: false,
  };
}

export const gerek = (k: Kimlik, ...izinler: string[]): void => {
  for (const i of izinler) if (!izinVar(k, i)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${i})`);
};
/** Kanalı, tarayıcıdan gelen istekle aynı izin kapısından geçirerek çağırır. */
export async function kanal<T>(c: Ctx, ad: string, ...a: unknown[]): Promise<T> {
  const izin = KANAL_IZIN[ad];
  if (!izin) throw new HttpHatasi(403, "izin-yok", `Bu kanal için yetki tanımı yok (${ad})`);
  gerek(c.kimlik!, ...izin.gerek);
  return await KANALLAR[ad]!(c, a) as T;
}

/** Okuma adımının firmaları: null = hepsi. */
export function firmaKapsami(o: Ortam, ayar: unknown, oge: Oge): number[] | null {
  const k = o.c.kimlik!, sec = ayar === "kayit" || ayar === undefined || ayar === null ? (Number(oge.firmaId) || o.akisFirma) : ayar === "tumu" ? null : Number(ayar);
  if (sec === null) return k.tumFirmalar ? null : [...k.firmalar];
  if (!firmaErisimi(k, sec)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izni yok");
  return [sec];
}
export async function firmaListesi(o: Ortam, ayar: unknown, oge: Oge): Promise<Array<{ id: number; kod: string }>> {
  return (await o.c.db.query<{ id: string; kod: string }>("SELECT id, kod FROM firma WHERE aktif AND ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY kod", [firmaKapsami(o, ayar, oge)])).rows.map((f) => ({ id: Number(f.id), kod: f.kod }));
}

/** Kuruş → "28075.50" */
export const tl = (kurus: unknown): string | null => {
  if (kurus === null || kurus === undefined) return null;
  const n = BigInt(Math.round(Number(kurus))), m = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${m / 100n}.${String(m % 100n).padStart(2, "0")}`;
};
export const evet = (v: unknown): string => (v ? "EVET" : "HAYIR");
export const sayi = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
/** SQL satırındaki alan adları kataloğun alan adlarıdır; bigint metin gelir, sayıya çevrilir. */
export const ogeYap = (r: Record<string, unknown>): Oge => Object.fromEntries(Object.entries(r).map(([a, v]): [string, Deger] => [a, v === undefined ? null : typeof v === "object" && v !== null ? String(v) : v as Deger]));
