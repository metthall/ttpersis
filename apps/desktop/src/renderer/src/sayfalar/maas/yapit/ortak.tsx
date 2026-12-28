import type { ReactNode } from "react";
import { sayiya, type Baglam, type Kaynak } from "./tipler";

export const sel = "h-8 rounded-md border bg-card px-1.5 text-xs";
export function Alan({ ad, children }: { ad: string; children: ReactNode }) { return <label className="flex flex-col gap-1 text-xs">{ad}{children}</label>; }

/** İlk sayısal sütun (tercihen ödenecek / net). */
export function sayisalSutun(k: Kaynak | undefined): number {
  if (!k) return 0;
  const sayisal = (i: number) => k.satirlar.some((r) => sayiya(r[i] ?? null) !== null);
  const o = k.basliklar.findIndex((b, i) => /öden/i.test(b) && sayisal(i));
  if (o >= 0) return o;
  const n = k.basliklar.findIndex((b, i) => /net/i.test(b) && sayisal(i));
  if (n >= 0) return n;
  return Math.max(0, k.basliklar.findIndex((_, i) => sayisal(i)));
}
export const varsayilanKaynak = (b: Baglam) => b.maasAd ?? b.kaynaklar[0]?.ad ?? "";
export function KaynakYok() { return <div className="flex flex-1 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">Kaynak yok. Önce bir elektronik tablo ya da tablo ekleyin.</div>; }
