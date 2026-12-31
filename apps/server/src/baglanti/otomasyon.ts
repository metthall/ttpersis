/** Bağlantı işlerinin otomasyon adımına bağlanması: ayarları kaydın değerleriyle doldurur. Yalnız çağrı anında kullanılır (eylemler.ts ile döngüsel içe aktarma). */
import { metinSuz } from "@bordro/ai";
import { ayarDegeri, BAGLANTI_TURLERI, type AkisDugum, type BaglantiIslemi, type Oge } from "@bordro/db/akis";
import { gorselRaporMeta } from "../ai/gorsel-rapor.js";
import { metinCoz, type Eylem } from "../otomasyon/eylemler.js";
import type { Ortam } from "../otomasyon/ortak.js";
import { hata422 } from "./depo.js";
import { baglantiSec, islemYap } from "./islemler.js";
import { ciftler, kisalt } from "./kayit.js";

type Ayar = Record<string, unknown>;
const cevrili = (oge: Oge, f: (s: string) => string): Oge => Object.fromEntries(Object.entries(oge).map(([k, v]) => [k, typeof v === "string" ? f(v) : v]));
const kaydinKendisi = (oge: Oge): Oge => Object.fromEntries(Object.entries(oge).filter(([k]) => !k.startsWith("_")));

/**
 * Liste biçimli ayarlarda (sütunlar, hücreler, notlar, araç girdileri) önce satırlar ayrılır, sonra alanlar doldurulur:
 * kayıttan gelen çok satırlı bir yazı yeni satır ya da yeni girdi açamaz. Adres ve JSON'a giren değerler kaçışlanır.
 */
async function girdiCoz(o: Ortam, is: BaglantiIslemi, a: Ayar, oge: Oge): Promise<Ayar> {
  const g: Ayar = {};
  for (const x of is.ayarlar) {
    const v = a[x.ad], s = String(v ?? "");
    if (x.ad === "baglantiId") continue;
    if (typeof v !== "string") { g[x.ad] = v; continue; }
    const coz = (y: string, kayit = oge) => metinCoz(y, kayit, x.etiket);
    // Başka programlara giden değerler ham kalır (tarih YYYY-AA-GG); eksik alanı yine metinCoz yakalar
    const ham = (y: string, kayit = oge) => { coz(y, kayit); return String(ayarDegeri(y, kayit) ?? "").trim(); };
    if (is.kod === "http_gonder" && x.ad === "govde") g.govde = s.trim() ? ham(s, cevrili(oge, (y) => JSON.stringify(y).slice(1, -1))) : kaydinKendisi(oge);
    else if (is.tur === "http" && x.ad === "yol") g.yol = ham(s, cevrili({ ...oge, bugun: oge.bugun ?? o.bugun }, (y) => encodeURIComponent(metinSuz(y))));
    else if (x.ad === "degerler") g.degerler = Object.fromEntries(ciftler(s).map(([ad, y]) => [ad, coz(y)]));
    else if (x.ad === "hucreler" || x.ad === "notlar") g[x.ad] = s.split(/\r?\n/).map((y) => coz(y).replace(/\s*\r?\n\s*/g, " "));
    else if (x.ad === "girdi") {
      const b = await baglantiSec(o.c, is, a.baglantiId), t = b.araclar.find((y) => y.ad === a.arac);
      if (!t) throw hata422(`${b.ad} bağlantısında “${String(a.arac ?? "")}” aracı yok`);
      g.girdi = Object.fromEntries(ciftler(s, Object.keys((t.sema?.properties ?? {}) as object)).map(([ad, y]) => [ad, ham(y)]));
    }
    else if (x.ad === "sohbet") g.sohbet = s || String(oge.sohbet ?? "");
    else if (x.tip === "uzun" || x.ad === "baslik" || x.ad === "metin") g[x.ad] = coz(s, { ...oge, bugun: oge.bugun ?? o.bugun });
    else { const y = ayarDegeri(s, { ...oge, bugun: oge.bugun ?? o.bugun }); g[x.ad] = typeof y === "string" ? coz(y) : y; }
  }
  return g;
}
export const baglantidanOku = async (o: Ortam, is: BaglantiIslemi, a: Ayar, oge: Oge): Promise<Oge[]> => islemYap(o.c, is.kod, a.baglantiId, await girdiCoz(o, is, a, oge));

const goster = (v: unknown): string => (Array.isArray(v) ? v.join("\n") : v !== null && typeof v === "object" ? Object.entries(v).map(([k, x]) => `${k}: ${String(x ?? "")}`).join("\n") : String(v ?? ""));
/** Hazır girdiden yapılacak iş; onay kutusunda ve denemede bu görünür, servise istek atılmaz. */
export async function eylemKur(c: Ortam["c"], is: BaglantiIslemi, baglantiId: unknown, girdi: Ayar): Promise<Eylem> {
  for (const x of is.ayarlar) if (x.zorunlu && !goster(girdi[x.ad]).trim()) throw hata422(`${x.etiket} boş`);
  const b = is.tur === "google" ? null : await baglantiSec(c, is, baglantiId);
  const ozet: Array<[string, string]> = [["Nereye", b ? `${BAGLANTI_TURLERI[b.tur].ad}: ${b.ad}` : "Google Workspace"]];
  for (const x of is.ayarlar) {
    if (x.ad === "baglantiId") continue;
    const gStr = goster(girdi[x.ad]).trim();
    if (!gStr) continue;
    if (x.ad === "raporId" && gStr !== "deneme-onizleme") {
      const meta = await gorselRaporMeta(c.db, gStr, c.kimlik!);
      ozet.push([x.etiket, meta ? (meta.erisimVar ? `${meta.dosyaAdi} (${meta.baslik}${meta.ucretIcerir ? " · ücret içerir" : ""})` : meta.baslik) : kisalt(gStr, 600)]);
    } else {
      ozet.push([x.etiket, kisalt(gStr, 600)]);
    }
  }
  return { tur: is.kod, metin: kisalt(goster(girdi.baslik ?? girdi.metin ?? girdi.dosyaAdi ?? girdi.arac ?? girdi.yol ?? "") || is.ad, 200), baglantiId: b?.id ?? null, girdi, ozet };
}
export const baglantiEylemi = async (o: Ortam, is: BaglantiIslemi, d: AkisDugum, oge: Oge): Promise<Eylem> => eylemKur(o.c, is, d.data.ayar.baglantiId, await girdiCoz(o, is, d.data.ayar, oge));
export async function baglantiyaYaz(c: Ortam["c"], is: BaglantiIslemi, e: Eylem): Promise<{ sonuc: string }> {
  const r = (await islemYap(c, is.kod, e.baglantiId, (e.girdi ?? {}) as Ayar))[0] ?? {}, ek = r.sonuc ?? r.yanit ?? r.adres;
  return { sonuc: is.kod === "mcp_cagir" ? String(r.sonuc ?? "Tamam") : `${is.ad}: tamam${ek ? ` (${kisalt(String(ek), 1000)})` : ""}` };
}
