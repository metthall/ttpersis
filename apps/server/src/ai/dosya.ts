/**
 * Sohbete yüklenen kullanıcı dosyaları (.xlsx, .xls, .csv, .pdf, .docx, .json, .xml, .txt).
 * Bellekte kullanıcı başına en çok 12 dosya, sunucu geneli 60 MB sınırı, 1 saat TTL ve magic byte doğrulamasıyla tutulur.
 */
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { HttpHatasi } from "../kimlik.js";

export const DOSYA_SINIRI = 15 * 1024 * 1024;
export const EN_COK_DOSYA = 4;
const EN_COK_AKTIF_DOSYA = 12;
const GLOBAL_BELLEK_SINIRI = 60 * 1024 * 1024;
const TTL_MS = 60 * 60 * 1000;

export const IZINLI_UZANTILAR = new Set([".xlsx", ".xls", ".csv", ".pdf", ".docx", ".json", ".xml", ".txt"]);

export interface YuklenenDosya {
  id: string;
  kullaniciId: number;
  ad: string;
  uzanti: string;
  boyut: number;
  icerik: Buffer;
  zaman: number;
}

const depo = new Map<string, YuklenenDosya>();

function temizle(simdi = Date.now()): void {
  for (const [id, d] of depo) {
    if (simdi - d.zaman > TTL_MS) depo.delete(id);
  }
}

function toplamBoyut(): number {
  let t = 0;
  for (const d of depo.values()) t += d.boyut;
  return t;
}

function imzaDogrula(uzanti: string, icerik: Buffer): void {
  if (uzanti === ".xlsx" || uzanti === ".docx") {
    if (icerik.length < 4 || icerik[0] !== 0x50 || icerik[1] !== 0x4b || icerik[2] !== 0x03 || icerik[3] !== 0x04) {
      throw new HttpHatasi(422, "gecersiz-dosya", `Dosya geçerli bir ${uzanti} (ZIP/OOXML) dosyası değil.`);
    }
  } else if (uzanti === ".pdf") {
    if (icerik.length < 5 || icerik.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new HttpHatasi(422, "gecersiz-dosya", "Dosya geçerli bir PDF dosyası değil.");
    }
  } else if (uzanti === ".xls") {
    const ole = icerik.length >= 4 && icerik[0] === 0xd0 && icerik[1] === 0xcf && icerik[2] === 0x11 && icerik[3] === 0xe0;
    const zip = icerik.length >= 4 && icerik[0] === 0x50 && icerik[1] === 0x4b;
    if (!ole && !zip) throw new HttpHatasi(422, "gecersiz-dosya", "Dosya geçerli bir Excel (.xls) dosyası değil.");
  }
}

export function guvenliYuklemeAdi(hamAd: string): { ad: string; uzanti: string } {
  const sade = hamAd.slice(0, 512).split(/[\\/]/).pop()?.replace(/[\u0000-\u001f<>:"|?*]/g, "_").trim() || "dosya";
  const uzanti = extname(sade).toLowerCase();
  if (!IZINLI_UZANTILAR.has(uzanti)) {
    throw new HttpHatasi(422, "gecersiz-girdi", `Desteklenmeyen dosya türü (${uzanti || "yok"}). İzin verilenler: ${[...IZINLI_UZANTILAR].join(", ")}`);
  }
  return { ad: sade.slice(0, 180), uzanti };
}

export function dosyaBeklet(kullaniciId: number, hamAd: string, icerik: Buffer): { id: string; ad: string; uzanti: string; boyut: number } {
  temizle();
  if (!icerik.length || icerik.length > DOSYA_SINIRI) {
    throw new HttpHatasi(422, "gecersiz-girdi", `Dosya boş olamaz ve en çok ${DOSYA_SINIRI / 1024 / 1024} MB olabilir.`);
  }
  const { ad, uzanti } = guvenliYuklemeAdi(hamAd);
  imzaDogrula(uzanti, icerik);
  const kullaniciDosyalari = [...depo.values()].filter((d) => d.kullaniciId === kullaniciId).sort((a, b) => a.zaman - b.zaman);
  while (kullaniciDosyalari.length >= EN_COK_AKTIF_DOSYA) {
    const eski = kullaniciDosyalari.shift();
    if (eski) depo.delete(eski.id);
  }
  if (toplamBoyut() + icerik.length > GLOBAL_BELLEK_SINIRI) {
    throw new HttpHatasi(429, "bellek-dolu", "Sunucu geçici dosya alanı dolu. Birkaç dakika sonra tekrar deneyin.");
  }
  const id = randomUUID();
  depo.set(id, { id, kullaniciId, ad, uzanti, boyut: icerik.length, icerik, zaman: Date.now() });
  return { id, ad, uzanti, boyut: icerik.length };
}

export function dosyaAl(kullaniciId: number, id: string): YuklenenDosya {
  temizle();
  const d = depo.get(id);
  if (!d || d.kullaniciId !== kullaniciId) {
    throw new HttpHatasi(404, "bulunamadi", "Yüklenen dosya bulunamadı veya süresi doldu. Dosyayı tekrar ekleyin.");
  }
  return d;
}

export function dosyaListele(kullaniciId: number): Array<{ id: string; ad: string; uzanti: string; boyut: number; yukleme: string }> {
  temizle();
  return [...depo.values()]
    .filter((d) => d.kullaniciId === kullaniciId)
    .sort((a, b) => b.zaman - a.zaman)
    .map((d) => ({ id: d.id, ad: d.ad, uzanti: d.uzanti, boyut: d.boyut, yukleme: new Date(d.zaman).toISOString() }));
}

export function dosyaSil(kullaniciId: number, id: string): boolean {
  const d = depo.get(id);
  if (!d || d.kullaniciId !== kullaniciId) return false;
  return depo.delete(id);
}
