/**
 * Mesai Hesabı ana süreç işleyicileri: okuma iş parçacığı, Excel sonucu okuma (yalnız bellekte), onay öncesi yedek.
 */
import {
  mesaiBordroyaOnayla, mesaiDepoyaYaz, mesaiDonemleri, mesaiExcelKaydet, mesaiExcelOnizle,
  mesaiExcelOtomatikEslestir, mesaiExcelSil, mesaiKurallariKaydet, mesaiMahsup, mesaiOnayGeriAl,
  type Veritabani,
} from "@bordro/db";
import type { IceKaynak } from "@bordro/db/tipler";
import log from "electron-log/main";
import type { Api, MesaiExcelDosyaOzeti } from "../shared/api";
import type { Okuyucu } from "./okuyucu";
import type { PythonIsci } from "./python";

// Kişiye özel hesap ve ay kapanışı yalnız sunucudadır (index.ts içinde sunucuyaOzgu)
type Kanallar = Exclude<Extract<keyof Api, `mesai:${string}`>, `mesai:ozelKural${string}` | "mesai:kapat" | "mesai:ac">;
type Isleyiciler = {
  [K in Kanallar]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

export function mesaiIsleyicileri(
  vt: () => Veritabani, python: PythonIsci, okuyucu: Okuyucu, yedek: () => Promise<string>,
): Isleyiciler {
  const kaynaklar = new Map<string, IceKaynak>();
  const kaynak = (anahtar: string) => {
    const k = kaynaklar.get(anahtar);
    if (!k) throw new Error("Excel dosyası yeniden okunmalı (uygulama yeniden başlatıldı).");
    return k;
  };
  return {
    "mesai:ay": (firmaId, yil, ay) => okuyucu.oku("mesai", firmaId, yil, ay),
    "mesai:donemler": (firmaId) => mesaiDonemleri(vt(), firmaId),
    "mesai:kurallarKaydet": (kurallar) => mesaiKurallariKaydet(vt(), kurallar),
    "mesai:depoyaYaz": (firmaId, yil, ay) => mesaiDepoyaYaz(vt(), firmaId, yil, ay),
    "mesai:mahsup": (firmaId, personelId, yil, ay, dk) => mesaiMahsup(vt(), firmaId, personelId, yil, ay, dk),
    "mesai:excelOku": async (yol, sayfa, baslikSatiri) => {
      const k = await python.cagir<IceKaynak>("excel.oku", { yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 }, 300_000);
      const anahtar = `${yol}|${k.sayfa}|${k.baslikSatiri}`;
      kaynaklar.delete(anahtar);
      kaynaklar.set(anahtar, k);
      while (kaynaklar.size > 3) kaynaklar.delete(kaynaklar.keys().next().value!);
      const ornekler = k.basliklar.map((_, i) => {
        const o: string[] = [];
        for (const s of k.satirlar) {
          const h = s.h[i];
          if (h !== null && h !== undefined) o.push(String(h));
          if (o.length === 3) break;
        }
        return o;
      });
      const ozet: MesaiExcelDosyaOzeti = {
        anahtar, dosya: k.dosya, sayfalar: k.sayfalar, sayfa: k.sayfa, baslikSatiri: k.baslikSatiri,
        basliklar: k.basliklar, ornekler, satirSayisi: k.satirlar.length, oneri: mesaiExcelOtomatikEslestir(k.basliklar),
      };
      return ozet;
    },
    "mesai:excelOnizle": (firmaId, yil, ay, anahtar, eslesme) => mesaiExcelOnizle(vt(), firmaId, yil, ay, kaynak(anahtar), eslesme),
    "mesai:excelKaydet": (firmaId, yil, ay, anahtar, eslesme, personelIdler) =>
      mesaiExcelKaydet(vt(), firmaId, yil, ay, kaynak(anahtar), eslesme, personelIdler),
    "mesai:excelSil": (firmaId, yil, ay, personelIdler) => mesaiExcelSil(vt(), firmaId, yil, ay, personelIdler),
    "mesai:onayla": async (firmaId, yil, ay, personelIdler) => {
      const dosya = await yedek();
      log.info("Mesai bordroya onay öncesi yedek", dosya);
      return { ...mesaiBordroyaOnayla(vt(), firmaId, yil, ay, personelIdler), yedek: dosya };
    },
    "mesai:onayGeriAl": (firmaId, yil, ay, personelIdler) => mesaiOnayGeriAl(vt(), firmaId, yil, ay, personelIdler),
  };
}
