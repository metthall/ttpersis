/** Bağlantı işlerinin tek kapısı: izin, açık bağlantı, TC/IBAN süzgeci, çağrı kaydı. Otomasyon ve agentlar yalnız buradan geçer. */
import { BAGLANTI_TURLERI, baglantiIslemi, istanbulTarihi, mcpMi, type BaglantiIslemi, type Oge } from "@bordro/db/akis";
import { baglantiSatiriOku, SERVIS_KAPSAM, servisleriNormallestir, type GoogleServis } from "../google/oauth.js";
import type { Ctx } from "../sunucu.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { baglantilar, cagriYaz, disariSuz, hata422, kimlikNoMu, sirCoz, type Baglanti } from "./depo.js";
import { googleIslemleri } from "./google-islem.js";
import { httpDene, httpIslemleri } from "./http-istek.js";
import { klasorDene, klasorIslemleri } from "./klasor.js";
import { mcpAraclari, mcpCagir } from "./mcp-istemci.js";
import { miroDene, miroIslemleri } from "./miro.js";
import { notionDene, notionIslemleri } from "./notion.js";
import { telegramDene, telegramIslemleri } from "./telegram.js";
import { temizYazi } from "./kayit.js";
import { metinAl, type Islem } from "./tipler.js";

const ISLEMLER: Record<string, Islem> = {
  ...notionIslemleri, ...miroIslemleri, ...telegramIslemleri, ...httpIslemleri, ...klasorIslemleri,
  mcp_cagir: async ({ db, b, g }) => {
    const girdi = g.girdi;
    if (girdi !== undefined && girdi !== null && girdi !== "" && typeof girdi !== "object") throw hata422("Aracın girdileri anlaşılmadı");
    return [{ sonuc: await mcpCagir(db, b, metinAl(g, "arac", true), (girdi || {}) as Record<string, unknown>) }];
  },
};
export const uygulananIslemler = (): string[] => [...Object.keys(ISLEMLER), ...Object.keys(googleIslemleri)];

export type CagriOrtami = Pick<Ctx, "db" | "kimlik" | "ip">;
/** İşin bağlantısı: seçilen ya da o türdeki tek açık bağlantı */
export async function baglantiSec(c: CagriOrtami, is: BaglantiIslemi, id: unknown): Promise<Baglanti> {
  const uyar = (b: Baglanti) => (is.tur === "mcp" ? mcpMi(b.tur) : b.tur === is.tur), ad = is.tur === "google" ? "Google" : BAGLANTI_TURLERI[is.tur].ad, no = Number(id) || 0;
  const l = (await baglantilar(c.db)).filter((b) => uyar(b) && b.acik && (!no || b.id === no));
  if (l.length === 1) return l[0]!;
  throw hata422(l.length ? `Birden çok ${ad} bağlantısı var; hangisi kullanılacak seçin` : no ? `Seçilen ${ad} bağlantısı kapalı ya da silinmiş` : `Açık ${ad} bağlantısı yok; AI > Bağlantılar'dan ekleyin`);
}
/** Gönderilen alanların ekrandaki adı ve uzunluğu; içerik yazılmaz */
const ozetle = (is: BaglantiIslemi, g: Record<string, unknown>): string => Object.entries(g).filter(([k, v]) => k !== "baglantiId" && v !== null && v !== undefined && v !== "").map(([k, v]) => `${is.ayarlar.find((x) => x.ad === k)?.etiket ?? k} (${(typeof v === "string" ? v : JSON.stringify(v)).length} harf)`).join(", ");

const temiz = (l: Oge[]): Oge[] => l.map((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [temizYazi(k), typeof v === "string" ? temizYazi(v) : v])));

export async function islemYap(c: CagriOrtami, kod: string, baglantiId: unknown, ham: Record<string, unknown>): Promise<Oge[]> {
  const is = baglantiIslemi(kod), k = c.kimlik;
  if (!is) throw hata422(`Bilinmeyen iş: ${kod}`);
  if (!k || !is.izin.every((x) => izinVar(k, x))) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${is.izin.join(", ")})`);
  const b = is.tur === "google" ? null : await baglantiSec(c, is, baglantiId);
  // Şirket içindeki klasör dışarısı değildir; geri kalan her yere TC ve IBAN maskelenerek gider
  for (const x of is.ayarlar) if (x.zorunlu && (ham[x.ad] === undefined || ham[x.ad] === null || String(ham[x.ad]).trim() === "")) throw hata422(`${x.etiket} boş`);
  for (const ad of is.kimlikler ?? []) if (ad !== "sohbet" && kimlikNoMu(ham[ad])) throw hata422(`${is.ayarlar.find((x) => x.ad === ad)?.etiket ?? ad} yerine TC ya da IBAN yazılmış; dışarı gönderilmedi`);
  const g = is.tur === "klasor" ? ham : Object.fromEntries(Object.entries(ham).map(([ad, v]) => [ad, is.kimlikler?.includes(ad) ? v : disariSuz(v)]));
  const bas = performance.now(), ortak = { db: c.db, kimlik: k, ip: c.ip, g, bugun: istanbulTarihi(new Date()) }; let hata: string | null = null;
  try { return temiz(b ? await ISLEMLER[kod]!({ ...ortak, b, s: sirCoz(b) }) : await googleIslemleri[kod]!(ortak)); } catch (e) {
    hata = e instanceof HttpHatasi ? e.message : "Beklenmeyen hata"; throw e;
  } finally {
    await cagriYaz(c.db, { baglanti: b, tur: b?.tur ?? "google", islem: kod === "mcp_cagir" ? `${is.ad}: ${String(ham.arac ?? "")}`.slice(0, 160) : is.ad, yazan: kod === "mcp_cagir" ? b?.araclar.find((x) => x.ad === ham.arac)?.yazan ?? true : is.yazan, kullanici: k.kullaniciAdi, ozet: ozetle(is, ham), hata, ms: performance.now() - bas });
  }
}

/** “Dene” düğmesi: servise zararsız bir istek atar. */
export async function dene(c: CagriOrtami, b: Baglanti): Promise<string> {
  const s = sirCoz(b);
  switch (b.tur) {
    case "notion": return notionDene(s);
    case "miro": return miroDene(s);
    case "telegram": return telegramDene(s);
    case "http": return httpDene(b, s);
    case "klasor": return klasorDene(b);
    case "craft": case "mcp": return `Bağlandı: ${(await mcpAraclari(c.db, b.id)).length} araç`;
    case "webhook": return "Adres hazır; öteki program yazınca akış başlar";
  }
}

const ISLEM_SERVISI = (kod: string): GoogleServis => (kod.startsWith("drive") ? "drive" : kod.startsWith("google_takvim") ? "takvim" : kod.startsWith("google_tablo") ? "sheets" : "gmailOku");
/** Şu an kullanılabilen işler: türünde açık bağlantı olanlar, Google'da bağlı ve açık servisler */
export async function acikIslemler(db: CagriOrtami["db"]): Promise<{ baglantilar: Baglanti[]; google: (kod: string) => boolean }> {
  const s = await baglantiSatiriOku(db), etkin = servisleriNormallestir(s?.etkin_servisler), bagli = s?.durum === "BAGLI";
  return { baglantilar: (await baglantilar(db)).filter((b) => b.acik), google: (kod) => { const v = ISLEM_SERVISI(kod); return bagli && etkin[v] && (!s.kapsamlar.length || s.kapsamlar.includes(SERVIS_KAPSAM[v])); } };
}
