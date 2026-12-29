/**
 * Yönetim sayfası > Modüller: sunucunun isteğe bağlı parçaları, eklentiler ve program modüllerinin durumu. YALNIZ OKUR
 * (Dış API'yi açıp kapatmak programdaki `api:ac` kanalıyladır). Modül durumlarının tek kaynağı docs/moduller.md "Durum özeti" tablosudur.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { apiAyari, apiOkumaHavuzu } from "../api/kapi.js";
import { venvPython } from "../cikti/isci.js";
import { tarayiciBul } from "../cikti/tarayici.js";
import { jsonYanit } from "../http.js";
import { izinVar } from "../kimlik.js";
import type { Rota } from "../sunucu.js";
import { driveDurumuOku } from "../yedek-zamanlayici.js";
import { yedekAcikMi, zamanlayiciAcik } from "./isler.js";

const DEPO = fileURLToPath(new URL("../../../../", import.meta.url));

export interface ModulDurumu { ad: string; durum: string; not: string }
/** docs/moduller.md içindeki "Durum özeti" tablosu; bulunamazsa boş liste. */
export function modulDurumlari(metin: string): ModulDurumu[] {
  const bolum = /^## Durum özeti\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(metin.replace(/\r\n/g, "\n"))?.[1] ?? "";
  return bolum.split("\n").filter((s) => s.startsWith("|")).slice(2)
    .map((s) => s.split("|").slice(1, -1).map((h) => h.replace(/[`*]/g, "").trim()))
    .filter((h) => h.length === 3 && h[0]).map(([ad, durum, not]) => ({ ad: ad!, durum: durum!, not: not! }));
}

const manifestT = z.object({ id: z.string().regex(/^[a-z0-9-]{2,60}$/), name: z.string().min(1).max(80), version: z.string().max(20), description: z.string().max(300), permissions: z.array(z.string().max(80)).max(50) });
/** `_` ile başlayan klasör örnektir. Eklentileri çalıştıran kod henüz yok; bu yüzden kurulu eklenti de çalışmaz ve ekranda böyle yazar. */
export function eklentiler(klasor = join(DEPO, "plugins")): Array<{ ad: string; surum: string | null; aciklama: string; izinler: string[]; gecerli: boolean }> {
  let adlar: string[] = [];
  try { adlar = readdirSync(klasor, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[_.]/.test(d.name)).map((d) => d.name).sort(); } catch { return []; }
  return adlar.map((ad) => {
    try {
      const m = manifestT.parse(JSON.parse(readFileSync(join(klasor, ad, "manifest.json"), "utf8")));
      return { ad: m.name, surum: m.version, aciklama: m.description, izinler: m.permissions, gecerli: true };
    } catch { return { ad, surum: null, aciklama: "manifest.json yok ya da hatalı", izinler: [], gecerli: false }; }
  });
}

export const modullerRotasi: Rota = {
  yontem: "GET", desen: "/api/moduller", izin: "kullanici.yonet",
  async yurut(c) {
    const k = c.kimlik!, klasor = process.env.TT_BACKUP_DIR?.trim();
    const api = await apiAyari(c.db), okuma = apiOkumaHavuzu(c.db).tur !== "yok";
    const python = Boolean(process.env.TT_PYTHON?.trim() ? existsSync(process.env.TT_PYTHON.trim()) : venvPython()), tarayici = tarayiciBul() !== null;
    let belge = "";
    try { belge = readFileSync(join(DEPO, "docs", "moduller.md"), "utf8"); } catch { /* belge yok: liste boş */ }
    const p = (kod: string, ad: string, acik: boolean, aciklama: string, nasil: string | null) => ({ kod, ad, acik, aciklama, nasil });
    jsonYanit(c.yanit, 200, {
      parcalar: [
        p("yedek", "Otomatik yedek", yedekAcikMi(), "Veritabanının şifreli yedeğini her gün alır", "Sunucuda ttpersis menüsü, 9 > 10"),
        p("drive", "Google Drive kopyası", Boolean(klasor && driveDurumuOku(klasor)), "Şifreli yedekleri şirketin Drive klasörüne kopyalar", "Sunucuda ttpersis menüsü, 9 > 11 (aç) ve 9 > 12 (kapat)"),
        p("kaynak", "Veri kaynaklarını okuma", zamanlayiciAcik(), "Klasör, Excel, veritabanı gibi kaynakları kendi sıklığında okur", null),
        p("api", "Dış API ve MCP", api.acik, "Başka programlar anahtarla, yalnız okuyarak bağlanır", okuma ? null : "Önce salt okunur veritabanı rolü kurulmalı"),
        p("asistan", "Yapay zekâ asistanı", c.ai !== null, "Program içinde soru yanıtlar; TC ve IBAN yapay zekâya gitmez", c.ai ? null : "Sunucuda config\\secrets\\integrations\\anthropic-api-key dosyasına API anahtarını ya da claude-oauth-token dosyasına üyelik belirtecini yazıp hizmeti yeniden başlatın"),
        p("python", "Excel ve PDF yardımcısı", python, "Excel okuma, Excel ve PDF çıktıları için gerekir", python ? null : "Sunucuda kurulu değil"),
        p("tarayici", "Bordro PDF'i için tarayıcı", tarayici, "Bordro ve pusula PDF'lerini Edge ya da Chrome üretir", tarayici ? null : "Sunucuda Edge ya da Chrome bulunamadı"),
      ],
      apiDegistirebilir: izinVar(k, "api.yonet") && k.tumFirmalar && (api.acik || okuma),
      eklentiler: eklentiler(), moduller: modulDurumlari(belge),
    });
  },
};
