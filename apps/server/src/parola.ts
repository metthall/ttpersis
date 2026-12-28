/** Parola özeti: scrypt, rastgele tuz, sabit zamanlı karşılaştırma. Biçim: scrypt$N$r$p$tuz$özet (base64). */
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

const KEYLEN = 64;
const VARSAYILAN_N = 32768; // 2^15
const R = 8;
const P = 1;
const MAXMEM = 128 * 1024 * 1024;

function scryptAsync(parola: string, tuz: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((coz, red) =>
    scrypt(parola.normalize("NFKC"), tuz, KEYLEN, { N: n, r, p, maxmem: MAXMEM }, (e, k) => (e ? red(e) : coz(k))));
}

export async function parolaOzetle(parola: string, n: number = VARSAYILAN_N): Promise<string> {
  const tuz = randomBytes(16);
  const k = await scryptAsync(parola, tuz, n, R, P);
  return `scrypt$${n}$${R}$${P}$${tuz.toString("base64")}$${k.toString("base64")}`;
}

export async function parolaDogrula(parola: string, ozet: string): Promise<boolean> {
  const [ad, n, r, p, tuz, hash] = ozet.split("$");
  if (ad !== "scrypt" || !n || !r || !p || !tuz || !hash) return false;
  const beklenen = Buffer.from(hash, "base64");
  const k = await scryptAsync(parola, Buffer.from(tuz, "base64"), Number(n), Number(r), Number(p));
  return k.length === beklenen.length && timingSafeEqual(k, beklenen);
}

/** Var olmayan kullanıcı için zaman farkını gizlemek amacıyla sahte doğrulama. */
let sahteOzet: Promise<string> | undefined;
export async function sahteDogrula(parola: string): Promise<void> {
  sahteOzet ??= parolaOzetle("sahte-parola-degil");
  await parolaDogrula(parola, await sahteOzet);
}

export const PAROLA_EN_AZ = 12;

/** Parola kuralı; ihlal varsa açıklama döndürür. */
export function parolaKuraliIhlali(parola: string, kullaniciAdi: string): string | null {
  if (parola.length < PAROLA_EN_AZ) return `Parola en az ${PAROLA_EN_AZ} karakter olmalı`;
  if (parola.length > 200) return "Parola çok uzun";
  if (parola.toLowerCase().includes(kullaniciAdi.toLowerCase())) return "Parola kullanıcı adını içeremez";
  if (!/[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(parola) || !/[0-9]/.test(parola)) return "Parola hem harf hem rakam içermeli";
  return null;
}

/** Yönetici onaylı sıfırlama / ilk kullanıcı için geçici parola (karıştırılabilir karakter yok). */
export function geciciParolaUret(uzunluk = 16): string {
  const harf = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const rakam = "23456789";
  const tum = harf + rakam;
  const sonuc = [harf[randomInt(harf.length)]!, rakam[randomInt(rakam.length)]!];
  while (sonuc.length < uzunluk) sonuc.push(tum[randomInt(tum.length)]!);
  for (let i = sonuc.length - 1; i > 0; i--) { const j = randomInt(i + 1); [sonuc[i], sonuc[j]] = [sonuc[j]!, sonuc[i]!]; }
  return sonuc.join("");
}
