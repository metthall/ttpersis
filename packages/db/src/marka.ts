/**
 * Firma marka kiti: logo, vurgu rengi ve belge altbilgisi. Bordro çıktıları (PDF) ve Word belgeleri bunu antet olarak kullanır.
 * Logo BLOB; denetim izine içerik değil yalnız tür ve boyut yazılır. Kayıt yoksa çıktılar antetsiz (eskisi gibi) üretilir.
 */
import { denetle } from "./kayitlar.js";
import type { FirmaMarka, MarkaAyari } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export const LOGO_AZAMI = 1024 * 1024;
export const ALT_BILGI_AZAMI = 400;

interface Satir {
  renk: string | null;
  alt_bilgi: string | null;
  logo: Uint8Array | null;
  logo_turu: "png" | "jpeg" | null;
}

const satir = (vt: Veritabani, firmaId: number) =>
  vt.tek<Satir>("SELECT renk, alt_bilgi, logo, logo_turu FROM firma_marka WHERE firma_id = :f", { f: firmaId });

export function markaGetir(vt: Veritabani, firmaId: number): FirmaMarka {
  const s = satir(vt, firmaId);
  return { renk: s?.renk ?? null, altBilgi: s?.alt_bilgi ?? null, logo: s?.logo ?? null, logoTuru: s?.logo_turu ?? null };
}

const ozet = (s: Satir | undefined) =>
  s && { renk: s.renk, alt_bilgi: s.alt_bilgi, logo: s.logo ? `${s.logo_turu}, ${s.logo.length} bayt` : null };

function yaz(vt: Veritabani, firmaId: number, degisiklik: Partial<Satir>): void {
  vt.islem(() => {
    if (!vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: firmaId })) throw new Error("Firma bulunamadı");
    const eski = satir(vt, firmaId);
    const yeni: Satir = { renk: null, alt_bilgi: null, logo: null, logo_turu: null, ...eski, ...degisiklik };
    vt.calistir(
      `INSERT INTO firma_marka (firma_id, renk, alt_bilgi, logo, logo_turu) VALUES (:f, :r, :a, :l, :t)
       ON CONFLICT (firma_id) DO UPDATE SET renk = :r, alt_bilgi = :a, logo = :l, logo_turu = :t,
         guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')`,
      { f: firmaId, r: yeni.renk, a: yeni.alt_bilgi, l: yeni.logo, t: yeni.logo_turu },
    );
    denetle(vt, "firma_marka", firmaId, eski ? "GÜNCELLE" : "EKLE", ozet(eski), ozet(yeni));
  });
}

export function markaKaydet(vt: Veritabani, firmaId: number, d: MarkaAyari): void {
  const renk = d.renk?.trim() || null;
  if (renk && !/^#[0-9a-fA-F]{6}$/.test(renk)) throw new Error("Renk #RRGGBB biçiminde olmalı");
  const alt = d.altBilgi?.replace(/\r\n/g, "\n").trim() || null;
  if (alt && alt.length > ALT_BILGI_AZAMI) throw new Error(`Altbilgi en çok ${ALT_BILGI_AZAMI} karakter olabilir`);
  yaz(vt, firmaId, { renk: renk?.toUpperCase() ?? null, alt_bilgi: alt });
}

/** Dosya içeriğinden tür (uzantıya güvenilmez). */
export function logoTuru(icerik: Uint8Array): "png" | "jpeg" | null {
  const bas = (...b: number[]) => b.every((x, i) => icerik[i] === x);
  if (bas(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (bas(0xff, 0xd8, 0xff)) return "jpeg";
  return null;
}

/** null = logoyu kaldır. */
export function logoKaydet(vt: Veritabani, firmaId: number, icerik: Uint8Array | null): void {
  if (!icerik) return yaz(vt, firmaId, { logo: null, logo_turu: null });
  if (icerik.length > LOGO_AZAMI) throw new Error("Logo en çok 1 MB olabilir");
  const tur = logoTuru(icerik);
  if (!tur) throw new Error("Logo PNG ya da JPEG olmalı");
  yaz(vt, firmaId, { logo: icerik, logo_turu: tur });
}
