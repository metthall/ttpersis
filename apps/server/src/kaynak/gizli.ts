/**
 * Veri kaynağı parolaları/anahtarları: AES-256-GCM. Anahtar veritabanında ve yedekte DEĞİL, sunucudaki dosyadadır
 * (TT_KAYNAK_ANAHTAR_DOSYASI; yoksa depo içinde git'e girmeyen `.kaynak-anahtari`, ilk kullanımda üretilir).
 * Dosya kaybolursa parolalar açılamaz; kaynak düzenlenip parola yeniden yazılır.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dosya = () => process.env.TT_KAYNAK_ANAHTAR_DOSYASI?.trim() || fileURLToPath(new URL("../../../../.kaynak-anahtari", import.meta.url));

function anahtar(uret: boolean): Buffer {
  if (uret) try { writeFileSync(dosya(), randomBytes(32).toString("base64"), { flag: "wx", mode: 0o600 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new Error("Parola anahtarı sunucuya yazılamadı"); }
  let k: Buffer;
  try { k = Buffer.from(readFileSync(dosya(), "utf8").trim(), "base64"); } catch { throw new Error("Kayıtlı parola açılamadı; kaynağı düzenleyip parolayı yeniden yazın"); }
  if (k.length !== 32) throw new Error("Parola anahtarı dosyası bozuk");
  return k;
}
/** `baglam` ek doğrulama verisidir (AAD): şifreli metin başka bağlama/kayda taşınamaz. */
export function alanSifrele(metin: string, baglam: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", anahtar(true), iv).setAAD(Buffer.from(baglam));
  const s = Buffer.concat([c.update(metin, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), s]).toString("base64")}`;
}
export function alanCoz(sifreli: string, baglam: string): string {
  const k = anahtar(false), b = Buffer.from(sifreli.replace(/^v1:/, ""), "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", k, b.subarray(0, 12)).setAAD(Buffer.from(baglam)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { throw new Error("Kayıtlı parola açılamadı; kaynağı düzenleyip parolayı yeniden yazın"); }
}
/** `kaynakId` ek doğrulama verisidir: şifreli metin başka kaynağa taşınamaz. */
export const gizliSifrele = (metin: string, kaynakId: number): string => alanSifrele(metin, `vk:${kaynakId}`);
export const gizliCoz = (sifreli: string, kaynakId: number): string => alanCoz(sifreli, `vk:${kaynakId}`);
