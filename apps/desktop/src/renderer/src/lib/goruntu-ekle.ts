/** Asistana eklenecek görüntü: tarayıcıda PNG'ye çevrilip küçültülür (dosya bilgileri de böylece düşer), sunucuda TC ve IBAN karartılır. */
import { goruntuYukle } from "../web/api-istemci";

const EN_UZUN_KENAR = 2000;
export interface EklenenGoruntu { id: string; veri: string; gizlenen: number }

export async function goruntuEkle(dosya: Blob): Promise<EklenenGoruntu> {
  let b: ImageBitmap;
  try { b = await createImageBitmap(dosya); } catch { throw new Error("Bu dosya görüntü olarak açılamadı. PNG ya da JPEG ekleyin."); }
  const oran = Math.min(1, EN_UZUN_KENAR / Math.max(b.width, b.height)), t = document.createElement("canvas");
  t.width = Math.max(1, Math.round(b.width * oran)); t.height = Math.max(1, Math.round(b.height * oran));
  const c = t.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, t.width, t.height);
  c.imageSmoothingQuality = "high"; c.drawImage(b, 0, 0, t.width, t.height); b.close();
  const png = await new Promise<Blob | null>((r) => t.toBlob(r, "image/png"));
  if (!png) throw new Error("Görüntü hazırlanamadı.");
  return goruntuYukle<EklenenGoruntu>(png);
}
