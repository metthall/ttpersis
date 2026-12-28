/**
 * Taşeron personel takibi ana süreç işleyicileri: dosya seçimi (puantaj Excel, SGK hizmet listesi, e-Fatura) + Python okuyucuları.
 * Python DB'ye yazmaz; okunan veri bellekte tutulur, aktarım onayında ana süreç doğrular ve kaydeder.
 */
import { basename } from "node:path";
import {
  taseronDonemHesabi, taseronFaturaKaydet, taseronFaturaSil, taseronFaturalar, taseronOzeti, taseronPersonelKaydet,
  taseronPuantajAktar, taseronPuantajOnizle, taseronSgkKaydet, taseronSgkMutabakat, taseronSurumKaydet, taseronSurumSil,
  type Veritabani,
} from "@bordro/db";
import type { TaseronFaturaDosyasi, TaseronPuantajDosyasi, TaseronSgkDosyasi } from "@bordro/db/tipler";
import { dialog, shell } from "electron";
import log from "electron-log/main";
import type { Api } from "../shared/api";
import type { PythonIsci } from "./python";

type Kanallar = Extract<keyof Api, `taseron:${string}`>;
type Isleyiciler = {
  [K in Kanallar]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

export function taseronIsleyicileri(vt: () => Veritabani, python: PythonIsci, yedek: () => Promise<string>): Isleyiciler {
  const dosyalar = new Map<string, { dosya: TaseronPuantajDosyasi; ad: string }>();
  const sec = async (ad: string, uzantilar: string[], coklu = false) => {
    const r = await dialog.showOpenDialog({ properties: coklu ? ["openFile", "multiSelections"] : ["openFile"], filters: [{ name: ad, extensions: uzantilar }] });
    return r.canceled ? [] : r.filePaths;
  };
  return {
    "taseron:ozet": (firmaId, bas) => taseronOzeti(vt(), firmaId, bas),
    "taseron:donem": (iliskiId, bas) => taseronDonemHesabi(vt(), iliskiId, bas),
    "taseron:faturalar": (iliskiId) => taseronFaturalar(vt(), iliskiId),
    "taseron:sgkMutabakat": (iliskiId, donem) => taseronSgkMutabakat(vt(), iliskiId, donem),
    "taseron:surumKaydet": (g) => taseronSurumKaydet(vt(), g),
    "taseron:surumSil": (id) => taseronSurumSil(vt(), id),
    "taseron:personelKaydet": (g) => taseronPersonelKaydet(vt(), g),
    "taseron:puantajDosyaSec": async (iliskiId) => {
      const [yol] = await sec("Puantaj (xlsx)", ["xlsx", "xlsm"]);
      if (!yol) return null;
      const dosya = await python.cagir<TaseronPuantajDosyasi>("taseron.puantaj_oku", { yol }, 300_000);
      const anahtar = `${iliskiId}|${yol}|${Date.now()}`;
      dosyalar.clear(); // yalnız son okunan dosya tutulur
      dosyalar.set(anahtar, { dosya, ad: basename(yol) });
      return { anahtar, dosya: basename(yol), onizleme: taseronPuantajOnizle(vt(), iliskiId, dosya) };
    },
    "taseron:puantajAktar": async (iliskiId, anahtar, yerler) => {
      const d = dosyalar.get(anahtar);
      if (!d) throw new Error("Puantaj dosyası yeniden seçilmeli (uygulama yeniden başlatıldı ya da başka dosya okundu).");
      const dosya = await yedek();
      log.info("Taşeron puantaj aktarımı öncesi yedek", dosya);
      const s = taseronPuantajAktar(vt(), iliskiId, d.dosya, yerler, d.ad);
      dosyalar.delete(anahtar);
      return s;
    },
    "taseron:sgkYukle": async (taseronFirmaId) => {
      const yollar = await sec("SGK hizmet listesi (pdf)", ["pdf"], true);
      const sonuc = [];
      for (const yol of yollar) {
        try {
          const d = await python.cagir<TaseronSgkDosyasi>("taseron.sgk_oku", { yol }, 300_000);
          const { satir } = taseronSgkKaydet(vt(), taseronFirmaId, d);
          sonuc.push({ dosya: basename(yol), donem: d.donem, belgeCesidi: d.belgeCesidi, satir });
        } catch (e) {
          sonuc.push({ dosya: basename(yol), hata: e instanceof Error ? e.message : String(e) });
        }
      }
      return sonuc;
    },
    "taseron:faturaDosyaOku": async () => {
      const [yol] = await sec("e-Fatura (pdf)", ["pdf"]);
      if (!yol) return null;
      return { dosya: basename(yol), fatura: await python.cagir<TaseronFaturaDosyasi>("taseron.fatura_oku", { yol }) };
    },
    "taseron:faturaKaydet": (g) => taseronFaturaKaydet(vt(), g),
    "taseron:faturaSil": (id) => taseronFaturaSil(vt(), id),
    "taseron:sozlesmeDosyaSec": async () => (await sec("Sözleşme", ["pdf", "docx", "doc", "jpg", "jpeg", "png"]))[0] ?? null,
    "taseron:dosyaAc": async (yol) => {
      const h = await shell.openPath(yol);
      if (h) throw new Error(`Dosya açılamadı: ${h}`);
    },
  };
}
