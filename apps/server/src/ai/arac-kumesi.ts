/**
 * Bir hedefin (asistan ya da agent) kullanabileceği araçlar: programla gelenler, kendi yazılanlar ve (yalnız agentta) iş yapanlar.
 * Seçim ve kapatma burada uygulanır; yetki yine her çağrıda, çağıran kullanıcınınkiyle denetlenir.
 */
import { gizliAlan, metinSuz, type AjanAraci, type AracCagrisi, type AracSonucu, type AracTanimi, type Skill } from "@bordro/ai";
import { kaynakAyarlari, kisaAd, kisiIster, seciliMi, type AiSecimi, type AracGirdiOzeti, type AracTarifi } from "@bordro/db/ai-gelistirme";
import { dugumAlanlari, dugumTanimi, istanbulTarihi, metindekiAlanlar, safCalistir, sutunlariBilinmez, tetikDugumu, type AkisCizimi, type AkisDugum, type Girdi, type Kosullar, type Oge } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { HttpHatasi } from "../kimlik.js";
import { tamAyarli } from "../otomasyon/adim.js";
import { kaynakCalistir } from "../otomasyon/kaynaklar.js";
import type { Ctx } from "../sunucu.js";
import { ARACLAR, aracCalistir, CEKIRDEK_ARAC_ADLARI } from "./araclar.js";
import { baglantiAracAdi, baglantiAraclari } from "./baglanti-araclari.js";
import { id, kanal, liste, tarih, type Arac, type Gorsel } from "./arac-ortak.js";
import { EYLEM_ARACLARI, eylemYurut, type IsOrtami } from "./eylem-araclari.js";
import { kapalilar, kendiAraclari, type KendiAraci } from "./hedef.js";

type Db = Havuz;
export interface KumeAraci extends Pick<Arac, "modul" | "etiket" | "sayfa" | "aciklama" | "girdi" | "yurut" | "gorsel"> { ad: string; kaynak: "program" | "eylem" | "kendi"; yazan: boolean; /** Dış bağlantının aracı */ dis?: boolean }
export interface AracKumesi {
  araclar: KumeAraci[]; tanimlar: AracTanimi[]; ajan: AjanAraci[];
  bul(ad: string): KumeAraci | undefined;
  yurut(c: Ctx, cagri: Pick<AracCagrisi, "ad" | "girdi">): Promise<AracSonucu>;
  gorsel(ad: string, girdi: unknown, sonucMetni?: string): Gorsel | null;
}

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
/** Model servisleri girdi adında yalnız bunları kabul eder. */
export const GIRDI_ADI = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const EN_COK_SATIR = 1000, AKIS_BEKLEME = 90_000, YAZAN_MODUL = "Kendi araçlarım";

function girdiZod(g: Pick<Girdi, "tip" | "etiket" | "zorunlu">): z.ZodType {
  const t = g.tip === "sayi" || g.tip === "para" ? z.number() : g.tip === "evet" ? z.boolean() : g.tip === "tarih" ? tarih : z.string().max(2000), y = t.describe(g.tip === "tarih" ? `${g.etiket} (YYYY-AA-GG)` : g.etiket);
  return g.zorunlu ? y : y.nullish();
}
const deger = (v: unknown): string | number | null => (v === undefined || v === null ? null : typeof v === "boolean" ? (v ? "EVET" : "HAYIR") : v as string | number);
/** Alan adlarını model servislerinin kabul edeceği biçime çevirir: Türkçe ad → güvenli ad. */
export function guvenliAdlar(adlar: readonly string[]): Map<string, string> {
  const m = new Map<string, string>(), kullanilan = new Set<string>();
  for (const ad of adlar) {
    let y = GIRDI_ADI.test(ad) ? ad : kisaAd(ad, "_", 36) || "alan";
    for (let i = 2; kullanilan.has(y); i++) y = `${y.replace(/_\d+$/, "")}_${i}`;
    kullanilan.add(y); m.set(ad, y);
  }
  return m;
}

// ---------- Veri kaynağından araç ----------
type VeriTarifi = Extract<AracTarifi, { tur: "veri" }>;
function veriSekli(t: VeriTarifi): Record<string, z.ZodType> {
  const s: Record<string, z.ZodType> = {}, kisi = kisiIster(t);
  if (kisi) s.personelId = kisi === "zorunlu" ? id : id.nullish().describe("Tek kişi için; verilmezse herkes");
  for (const x of kaynakAyarlari(t.kaynak)) {
    if (!t.aiDoldurur.includes(x.ad) || x.ad === "kimin") continue;
    if (x.tip === "firma") s.firmaId = id.nullable().describe("null: kullanıcının görebildiği bütün firmalar");
    else if (x.tip === "donem") s.donem = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("YYYY-AA");
    else if (x.tip === "secim") s[x.ad] = z.enum(x.secenekler!.map((y) => y.kod || "HEPSİ") as [string, ...string[]]).describe(`${x.etiket}: ${x.secenekler!.map((y) => `${y.kod || "HEPSİ"} = ${y.ad}`).join(", ")}`);
    else if (x.tip === "evet") s[x.ad] = z.boolean().describe(x.etiket);
    else if (x.tip === "sayi") s[x.ad] = z.number().describe(x.etiket);
    else s[x.ad] = z.string().max(500).describe(`${x.etiket}${x.ipucu ? `. ${x.ipucu}` : ""}`);
  }
  for (const g of t.girdiler) s[g.ad] = girdiZod(g);
  return s;
}
/** Verilmeyen girdiye bakan koşul satırı atlanır: "şube yazılırsa ona göre süz". */
const kosulKur = (k: Kosullar | null, girdiler: Set<string>, verilen: Oge): Kosullar | null => {
  const satirlar = (k?.satirlar ?? []).filter((s) => !metindekiAlanlar(s.deger ?? "").some((x) => girdiler.has(x) && verilen[x] === null));
  return satirlar.length ? { bagla: k!.bagla, satirlar } : null;
};
async function veriCalistir(c: Ctx, t: VeriTarifi, g: Record<string, unknown>): Promise<unknown> {
  const tanim = dugumTanimi(t.kaynak)!, bugun = istanbulTarihi(new Date()), ayar = { ...tamAyarli({ id: "arac", data: { tur: t.kaynak, ayar: t.ayar } }).data.ayar };
  if ("firma" in ayar && ayar.firma === "kayit") ayar.firma = "tumu";
  for (const x of kaynakAyarlari(t.kaynak)) {
    if (!t.aiDoldurur.includes(x.ad)) continue;
    ayar[x.ad] = x.ad === "kimin" ? (g.personelId ? "kayit" : "hepsi") : x.tip === "firma" ? (g.firmaId ?? "tumu") : x.tip === "secim" ? (g[x.ad] === "HEPSİ" && x.secenekler!.some((y) => !y.kod) ? "" : g[x.ad]) : g[x.ad];
  }
  const ek: Oge = Object.fromEntries(t.girdiler.map((x) => [x.ad, deger(g[x.ad])])), adlar = new Set(Object.keys(ek)), oge: Oge = { _tarih: bugun, ...(g.personelId ? { personelId: Number(g.personelId) } : {}) };
  let l = await kaynakCalistir({ c, akisFirma: null, bugun }, t.kaynak, tanim.izin ?? [], ayar, oge);
  const saf = (tur: string, a: Record<string, unknown>) => { const s = safCalistir({ id: "arac", data: { tur, ayar: a } }, l, bugun, (_o, m) => { throw hata422(m); }); l = s?.cikis ?? []; };
  const kosullar = kosulKur(t.kosullar, adlar, ek);
  if (kosullar) { l = l.map((x) => ({ ...x, ...ek })); saf("filtre", { kosullar }); }
  if (t.sirala) saf("sirala", t.sirala);
  const etiket = new Map((tanim.alanlar ?? []).map((x) => [x.ad, x.etiket]));
  const kolonlar = t.alanlar.length ? t.alanlar : [...new Set(l.flatMap((x) => Object.keys(x)))].filter((k) => !adlar.has(k) || !kosullar);
  return liste(l.map((x) => Object.fromEntries(kolonlar.filter((k) => !k.startsWith("_") && !gizliAlan(k)).map((k) => [etiket.get(k) ?? k, x[k] ?? null]))), {}, Math.min(EN_COK_SATIR, t.enCok));
}

// ---------- Otomasyon akışından araç ----------
interface AkisBilgisi { ad: string; girdiler: Girdi[]; yazan: boolean; /** Yazan her adım onaya mı düşüyor */ sorar: boolean }
async function akisBilgisi(db: Db, akisId: number): Promise<AkisBilgisi | null> {
  const r = (await db.query<{ ad: string; tetik: string; cizim: AkisCizimi }>("SELECT a.ad, a.tetik, s.cizim FROM otomasyon_akisi a JOIN otomasyon_surumu s ON s.akis_id = a.id AND s.no = a.surum WHERE a.id = $1", [akisId])).rows[0];
  if (!r || r.tetik !== "elle") return null;
  const acik = r.cizim.nodes.filter((n) => !n.data.kapali), eylemler = acik.filter((n) => dugumTanimi(n.data.tur)?.grup === "eylem"), dolayli = acik.some((n) => n.data.tur === "altAkis" || n.data.tur === "agent");
  return {
    ad: r.ad, girdiler: (tetikDugumu(r.cizim)!.data.ayar.girdiler ?? []) as Girdi[], yazan: dolayli || eylemler.length > 0 || acik.some((n) => dugumTanimi(n.data.tur)?.grup === "insan"),
    sorar: !dolayli && eylemler.every((n) => dugumTanimi(n.data.tur)!.onay !== "secilir" || n.data.ayar.onay === true),
  };
}
async function akisCalistir(c: Ctx, akisId: number, girdiler: Oge): Promise<unknown> {
  const no = await kanal<number | null>(c, "otomasyon:calistir", akisId, girdiler), son = Date.now() + AKIS_BEKLEME;
  if (no === null) return { durum: "Çalışacak kayıt yok" };
  for (;;) {
    const r = (await c.db.query<{ durum: string; hata: string | null }>("SELECT durum, hata FROM otomasyon_calismasi WHERE id = $1", [no])).rows[0];
    if (!r || (r.durum !== "SIRADA" && r.durum !== "ÇALIŞIYOR") || Date.now() > son) {
      const adimlar = (await c.db.query<{ ad: string; durum: string; mesaj: string | null; cikan: Record<string, Oge[]> | null }>("SELECT dugum_adi AS ad, durum, mesaj, cikan_ornek AS cikan FROM otomasyon_adimi WHERE calisma_id = $1 ORDER BY id", [no])).rows;
      const cikan = Object.values([...adimlar].reverse().find((x) => x.cikan && Object.values(x.cikan).some((l) => l.length))?.cikan ?? {}).flat();
      return {
        durum: r?.durum ?? "YOK", ...(r?.durum === "SIRADA" || r?.durum === "ÇALIŞIYOR" ? { not: "Akış henüz bitmedi; Otomasyon > Çalışmalar'da sürüyor." } : r?.durum === "BEKLİYOR" ? { not: "Akış bir onay ya da süre bekliyor." } : {}), hata: r?.hata ?? null,
        adimlar: adimlar.map((x) => ({ adim: x.ad, durum: x.durum, mesaj: x.mesaj })), sonuc: liste(cikan.map((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("_") && !gizliAlan(k))))),
      };
    }
    await new Promise((coz) => setTimeout(coz, 400));
  }
}

// ---------- Kendi yazılan aracın denetimi ve kuruluşu ----------
/** Tarifin sorunu; yoksa null. Kaydederken ve listede kullanılır. */
export async function tarifSorunu(db: Db, t: AracTarifi): Promise<string | null> {
  if (t.tur === "hazir") {
    const a = Object.hasOwn(ARACLAR, t.arac) && t.arac !== "skill_oku" ? ARACLAR[t.arac]! : null;
    if (!a) return "Dayandığı hazır araç programda yok";
    const sekil = a.girdi.shape as Record<string, z.ZodType>;
    for (const [k, v] of Object.entries(t.sabit)) {
      if (!Object.hasOwn(sekil, k)) return `“${k}” bu aracın girdisi değil`;
      const r = sekil[k]!.safeParse(v);
      if (!r.success) return `${k}: ${r.error.issues[0]?.message ?? "değer geçersiz"}`;
    }
    return null;
  }
  if (t.tur === "akis") return await akisBilgisi(db, t.akisId) ? null : "Akış bulunamadı, yayımlanmamış ya da “Elle ya da başka akıştan” başlamıyor";
  const k = dugumTanimi(t.kaynak);
  if (k?.grup !== "veri") return "Veri kaynağı seçin";
  const ayarlar = kaynakAyarlari(t.kaynak);
  for (const x of ayarlar) if (x.zorunlu && !t.aiDoldurur.includes(x.ad) && !String(t.ayar[x.ad] ?? "").trim()) return `${x.etiket} seçilmedi ya da yazılmadı`;
  if (t.aiDoldurur.some((ad) => !ayarlar.some((x) => x.ad === ad && x.tip !== "sorgu" && x.tip !== "baglanti"))) return "Yapay zekâya bırakılan ayarlardan biri bu kaynakta yok";
  if (!t.aiDoldurur.includes("donem") && t.ayar.donem === "kayit") return "Ay için “kayıttaki dönem” seçilemez; bu ay, geçen ay, belirli bir ay seçin ya da yapay zekâya bırakın";
  const bilinen = dugumAlanlari({ id: "arac", data: { tur: t.kaynak, ayar: t.ayar } } as AkisDugum), acik = sutunlariBilinmez(t.kaynak), alanVar = (ad: string) => acik || bilinen.some((x) => x.ad === ad);
  const kullanilan = new Set([...ayarlar.map((x) => x.ad), "firmaId", "personelId", ...bilinen.map((x) => x.ad)]);
  for (const g of t.girdiler) {
    if (!GIRDI_ADI.test(g.ad)) return `Soru adı “${g.ad || "boş"}” geçersiz: İngilizce harf, rakam ve alt çizgi kullanın`;
    if (kullanilan.has(g.ad)) return `Soru adı “${g.ad}” kaynakta zaten var; başka ad verin`;
    kullanilan.add(g.ad);
  }
  for (const s of t.kosullar?.satirlar ?? []) {
    if (!alanVar(s.alan)) return `Koşuldaki “${s.alan || "boş"}” alanı bu kaynakta yok`;
    const yok = metindekiAlanlar(s.deger ?? "").find((x) => !t.girdiler.some((g) => g.ad === x) && !alanVar(x));
    if (yok) return `Koşuldaki {${yok}} bu araçta sorulmuyor`;
  }
  if (t.sirala && !alanVar(t.sirala.alan)) return "Sıralama alanı bu kaynakta yok";
  return t.alanlar.some((x) => !alanVar(x)) ? "Gösterilecek alanlardan biri bu kaynakta yok" : null;
}

type Kurulan = { arac: KumeAraci; akis?: AkisBilgisi };
async function kendiKur(db: Db, k: Pick<KendiAraci, "ad" | "etiket" | "aciklama" | "tanim">): Promise<Kurulan | null> {
  const t = k.tanim, ortak = { ad: k.ad, etiket: k.etiket, aciklama: k.aciklama, kaynak: "kendi" as const, modul: YAZAN_MODUL, yazan: false };
  if (await tarifSorunu(db, t)) return null;
  if (t.tur === "veri") return { arac: { ...ortak, sayfa: null, girdi: z.object(veriSekli(t)), yurut: (c, g) => veriCalistir(c, t, g) } };
  if (t.tur === "hazir") {
    const a = ARACLAR[t.arac]!, tam = (g: unknown) => a.girdi.parse({ ...(g as object), ...t.sabit }) as never;
    return { arac: { ...ortak, sayfa: a.sayfa, aciklama: `${k.aciklama}\n\nDayandığı araç: ${a.aciklama}`, girdi: z.object(Object.fromEntries(Object.entries(a.girdi.shape as Record<string, z.ZodType>).filter(([ad]) => !Object.hasOwn(t.sabit, ad)))), yurut: (c, g, s) => a.yurut(c, tam(g), s), ...(a.gorsel ? { gorsel: (g: never, sonuc?: unknown) => a.gorsel!(tam(g), sonuc) } : {}) } };
  }
  const b = (await akisBilgisi(db, t.akisId))!, adlar = guvenliAdlar(b.girdiler.map((x) => x.ad));
  return { akis: b, arac: { ...ortak, sayfa: "otomasyon", yazan: b.yazan, girdi: z.object(Object.fromEntries(b.girdiler.map((x) => [adlar.get(x.ad)!, girdiZod(x)]))),
    yurut: (c, g) => akisCalistir(c, t.akisId, Object.fromEntries(b.girdiler.map((x) => [x.ad, deger(g[adlar.get(x.ad)!])]))) } };
}

const programAraci = (ad: string, a: Arac): KumeAraci => ({ ...a, ad, kaynak: "program", yazan: false });
const eylemAraci = (ad: string, is: IsOrtami | null): KumeAraci => { const a = EYLEM_ARACLARI[ad]!; return { ad, modul: a.modul, etiket: a.etiket, sayfa: a.sayfa, aciklama: a.aciklama, girdi: a.girdi, kaynak: "eylem", yazan: true, yurut: (c, g) => { if (!is) throw hata422("Bu araç yalnız agent çalışırken kullanılır"); return eylemYurut(c, is, a, g); } }; };

/** Programdaki bütün araçlar (ekran listesi); kendi yazılanlardan kurulamayan `sorun` ile gelir. */
export async function butunAraclar(db: Db): Promise<Array<{ arac: KumeAraci; kendi?: KendiAraci; sorun?: string }>> {
  const l: Array<{ arac: KumeAraci; kendi?: KendiAraci; sorun?: string }> = [
    ...Object.entries(ARACLAR).map(([ad, a]) => ({ arac: programAraci(ad, a) })), ...Object.keys(EYLEM_ARACLARI).map((ad) => ({ arac: eylemAraci(ad, null) })),
  ];
  l.push(...(await baglantiAraclari(db, null)).map((arac) => ({ arac })));
  for (const k of await kendiAraclari(db)) {
    const x = await kendiKur(db, k);
    l.push(x ? { arac: x.arac, kendi: k } : { kendi: k, sorun: await tarifSorunu(db, k.tanim) ?? "Araç kurulamadı", arac: { ad: k.ad, etiket: k.etiket, aciklama: k.aciklama, modul: YAZAN_MODUL, sayfa: null, kaynak: "kendi", yazan: false, girdi: z.object({}), yurut: async () => null } });
  }
  return l;
}
/** Bu adı programın kendisi kullanıyor mu */
export const programAdi = (ad: string): boolean => Object.hasOwn(ARACLAR, ad) || Object.hasOwn(EYLEM_ARACLARI, ad) || ad === "sonuc_ver" || baglantiAracAdi(ad);

export const jsonSema = (g: z.ZodObject): Record<string, unknown> => { const { $schema: _s, ...x } = z.toJSONSchema(g, { io: "input" }) as Record<string, unknown>; return x; };
const TANIM_BELLEGI = new WeakMap<z.ZodObject, Record<string, unknown>>();
const sema = (g: z.ZodObject): Record<string, unknown> => { let x = TANIM_BELLEGI.get(g); if (!x) TANIM_BELLEGI.set(g, x = jsonSema(g)); return x; };

/** Aracın girdileri, ekranda okunur biçimde */
export function girdiOzeti(g: z.ZodObject): AracGirdiOzeti[] {
  type S = { type?: string; enum?: string[]; const?: string; anyOf?: S[]; description?: string; properties?: Record<string, S>; required?: string[] };
  const s = sema(g) as S, zorunlu = new Set(s.required ?? []);
  return Object.entries(s.properties ?? {}).map(([ad, x]) => {
    const ic = x.anyOf?.find((y) => y.type !== "null") ?? x, tip = ic.enum ? "secim" as const : ic.type === "integer" || ic.type === "number" ? "sayi" as const : ic.type === "boolean" ? "evet" as const : ic.type === "string" ? "metin" as const : "karisik" as const;
    return { ad, tip, zorunlu: zorunlu.has(ad), aciklama: x.description ?? ic.description ?? "", ...(ic.enum ? { secenekler: ic.enum } : {}) };
  });
}

export function kumeYap(araclar: KumeAraci[], skiller: readonly Skill[]): AracKumesi {
  const m = new Map(araclar.map((a) => [a.ad, a]));
  const direkt = araclar.length > 95
    ? araclar.filter((a) => CEKIRDEK_ARAC_ADLARI.has(a.ad) || a.kaynak === "eylem" || a.kaynak === "kendi" || a.dis)
    : araclar;

  const katalogAra = async (g: { sorgu?: string; modul?: string; limit?: number }) => {
    const q = (g.sorgu ?? "").toLocaleLowerCase("tr").trim();
    const parcalar = q.split(/\s+/).filter(Boolean);
    const mod = (g.modul ?? "").toLocaleLowerCase("tr").trim();
    const ara = (modulFiltre: string) => {
      const adaylar = araclar.filter((a) => a.ad !== "arac_ara" && a.ad !== "arac_calistir" && (!modulFiltre || a.modul.toLocaleLowerCase("tr").includes(modulFiltre)));
      const puanli = adaylar.map((a) => {
        const metin = `${a.ad} ${a.etiket} ${a.modul} ${a.aciklama}`.toLocaleLowerCase("tr");
        const puan = parcalar.length ? parcalar.reduce((t, p) => t + (a.ad.toLowerCase().includes(p) ? 4 : a.etiket.toLocaleLowerCase("tr").includes(p) ? 3 : metin.includes(p) ? 1 : 0), 0) : 1;
        return { a, puan };
      }).filter((x) => !parcalar.length || x.puan > 0).sort((x, y) => y.puan - x.puan);
      return { adaylar, puanli };
    };
    let { adaylar, puanli } = ara(mod);
    let modulDusuruldu = false;
    // Yanlış modül adı verilirse 0 sonuç dönmek yerine tüm modüllerde otomatik yeniden ara.
    if (mod && parcalar.length > 0 && puanli.length === 0) {
      ({ adaylar, puanli } = ara(""));
      modulDusuruldu = true;
    }
    const sinir = Math.min(30, Math.max(1, g.limit ?? 12));
    const moduller = [...new Set(araclar.map((a) => a.modul))].sort((a, b) => a.localeCompare(b, "tr"));
    return {
      toplamKatalog: adaylar.length,
      eslesenSayisi: puanli.length,
      ...(modulDusuruldu ? { not: `"${g.modul}" modülünde eşleşme bulunamadığı için tüm modüllerde arandı.` } : {}),
      moduller,
      sonuclar: puanli.slice(0, sinir).map(({ a }) => ({
        ad: a.ad,
        modul: a.modul,
        etiket: a.etiket,
        aciklama: a.aciklama,
        girdiler: girdiOzeti(a.girdi),
      })),
    };
  };

  return {
    araclar,
    get tanimlar() { return direkt.map((a) => ({ ad: a.ad, aciklama: a.aciklama, girdi: sema(a.girdi) })); },
    get ajan() { return direkt.map((a) => ({ ad: a.ad, aciklama: a.aciklama, sekil: a.girdi.shape, girdi: sema(a.girdi) })); },
    bul: (ad) => m.get(ad),
    async yurut(c, cagri) {
      if (cagri.ad === "arac_ara" && m.has("arac_ara")) {
        const g = m.get("arac_ara")!.girdi.safeParse(cagri.girdi);
        if (!g.success) return { metin: "Geçersiz arama girdisi.", hata: true };
        return { metin: JSON.stringify(await katalogAra(g.data as { sorgu?: string; modul?: string; limit?: number })), hata: false };
      }
      if (cagri.ad === "arac_calistir" && m.has("arac_calistir")) {
        const g = m.get("arac_calistir")!.girdi.safeParse(cagri.girdi);
        if (!g.success) return { metin: "Geçersiz dinamik araç çağrısı. `ad` ve `girdi` alanlarını kontrol edin.", hata: true };
        const { ad, girdi } = g.data as { ad: string; girdi: Record<string, unknown> };
        if (ad === "arac_ara" || ad === "arac_calistir") return { metin: "Meta araç iç içe çağrılamaz.", hata: true };
        const hedef = m.get(ad);
        if (!hedef) return { metin: `Araç bulunamadı veya bu hedefe kapalı: ${ad}`, hata: true };
        return aracCalistir(c, hedef, skiller, { ad, girdi });
      }
      const a = m.get(cagri.ad);
      return a ? aracCalistir(c, a, skiller, cagri) : { metin: `Bilinmeyen araç: ${cagri.ad}`, hata: true };
    },
    gorsel(ad, girdi, sonucMetni) {
      let hedefAd = ad;
      let hedefGirdi = girdi;
      if (ad === "arac_calistir" && girdi && typeof girdi === "object") {
        const d = girdi as { ad?: unknown; girdi?: unknown };
        if (typeof d.ad === "string") {
          hedefAd = d.ad;
          hedefGirdi = d.girdi ?? {};
        }
      }
      const a = m.get(hedefAd), g = a?.gorsel ? a.girdi.safeParse(hedefGirdi) : null;
      if (!g?.success) return null;
      let sonuc: unknown = undefined;
      if (sonucMetni) { try { sonuc = JSON.parse(sonucMetni); } catch { sonuc = undefined; } }
      return a!.gorsel!(g.data as never, sonuc);
    },
  };
}

/**
 * Hedefin araç kümesi. `is` verilmezse (asistan) yazan hiçbir araç girmez. Yetkiye göre DEĞİŞMEZ (değişirse sohbet geçmişinin
 * düşünme blokları geçersiz olur); yetki çağrı anında denetlenir. `skill_oku` her zaman vardır.
 */
export async function hedefKumesi(db: Db, araclar: AiSecimi, skiller: readonly Skill[], is: IsOrtami | null): Promise<AracKumesi> {
  const kapali = await kapalilar(db, "arac"), acik = (ad: string) => !kapali.has(ad) && seciliMi(araclar, ad);
  const l: KumeAraci[] = Object.entries(ARACLAR).filter(([ad]) => ad === "skill_oku" || ad === "arac_ara" || ad === "arac_calistir" || acik(ad)).map(([ad, a]) => programAraci(ad, a));
  if (is) l.push(...Object.keys(EYLEM_ARACLARI).filter(acik).map((ad) => eylemAraci(ad, is)));
  l.push(...(await baglantiAraclari(db, is)).filter((x) => acik(x.ad) && (is !== null || !x.yazan)));
  for (const k of (await kendiAraclari(db)).filter((x) => acik(x.ad) && !programAdi(x.ad))) {
    const x = await kendiKur(db, k);
    if (!x || (x.arac.yazan && !is)) continue;
    // Akış kendi adımlarının ayarıyla yazar; agentın serbestliğinden fazlasını yapamaz.
    if (x.akis?.yazan && is && (is.serbestlik === "hazirla" || (is.serbestlik === "sor" && !x.akis.sorar))) {
      const neden = is.serbestlik === "hazirla" ? "Bu çalışma hiçbir yere yazmaz; akış çalıştırılmadı." : `“${x.akis.ad}” akışı bazı işleri sormadan yapıyor. Çalıştırmak için agentın serbestliği “Yapar, haber verir” olmalı ya da akıştaki adımlarda “Önce bana sor” açılmalı.`;
      l.push({ ...x.arac, yurut: async () => { throw hata422(neden); } });
    } else l.push(x.arac);
  }
  return kumeYap(l, skiller);
}

/** Deneme: kaydedilmiş ya da taslak araç, deneyenin yetkisiyle bir kez çalışır. */
export async function aracDene(c: Ctx, x: { ad: string } | { taslak: Pick<KendiAraci, "ad" | "etiket" | "aciklama" | "tanim"> }, girdi: unknown, skiller: readonly Skill[]): Promise<AracSonucu & { ms: number }> {
  let a: KumeAraci | undefined;
  if ("taslak" in x) {
    const s = await tarifSorunu(c.db, x.taslak.tanim);
    if (s) throw hata422(s);
    a = (await kendiKur(c.db, x.taslak))?.arac;
  } else a = (await butunAraclar(c.db)).find((y) => y.arac.ad === x.ad && !y.sorun)?.arac;
  if (!a) throw new HttpHatasi(404, "bulunamadi", "Araç bulunamadı");
  if (a.kaynak === "eylem") throw hata422("İş yapan araçlar buradan denenmez; agentı “Dene” ile çalıştırın, yapacağı iş yazılmadan gösterilir");
  if (a.yazan) throw hata422("Bu akış yazan adımlar içeriyor; Otomasyon ekranındaki Dene ile deneyin");
  const bas = Date.now(), s = await aracCalistir(c, a, skiller, { ad: a.ad, girdi });
  return { ...s, metin: metinSuz(s.metin), ms: Date.now() - bas };
}
/** Taslağın soracağı bilgiler (deneme formu) */
export async function taslakGirdileri(db: Db, taslak: Pick<KendiAraci, "ad" | "etiket" | "aciklama" | "tanim">): Promise<{ sorun: string | null; girdiler: AracGirdiOzeti[] }> {
  const sorun = await tarifSorunu(db, taslak.tanim), k = sorun ? null : await kendiKur(db, taslak);
  return { sorun, girdiler: k ? girdiOzeti(k.arac.girdi) : [] };
}
