/**
 * AI > Bağlantılar ekranının uçları (`ai.yonet`), webhook kapısı ve MCP girişinin dönüşü.
 * Anahtar ve gizli adres yalnız yazılır, hiçbir yanıtta dönmez. Webhook adresi bir kez gösterilir, veritabanında yalnız özeti durur.
 */
import { randomBytes } from "node:crypto";
import { BlockList, isIPv6 } from "node:net";
import { BAGLANTI_TURLERI, mcpMi, type BaglantiCagrisi, type BaglantiOzeti, type BaglantiTuru } from "@bordro/db/akis";
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import { baglantiBul, baglantilar, cagriYaz, durumYaz, hata422, sirCoz, sirSifrele, type Baglanti, type Sir } from "../baglanti/depo.js";
import { adresDenetle } from "../baglanti/http-istek.js";
import { dene } from "../baglanti/islemler.js";
import { olayEkle } from "../baglanti/izleyici.js";
import { duzKayit, kisalt } from "../baglanti/kayit.js";
import { GIRIS_GEREKLI, girisBaslat, girisBitir, mcpAraclari, sirayla } from "../baglanti/mcp-istemci.js";
import { denetimYaz } from "../denetim.js";
import { baglantiSatiriOku, SERVIS_KAPSAM, servisleriNormallestir, sha256Hex, TUM_SERVISLER } from "../google/oauth.js";
import { jsonYanit, sayiParam } from "../http.js";
import { klasorCoz } from "../kaynak/klasor.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const izin = "ai.yonet", KOK = "/api/dis-baglantilar";
const metin = (n: number) => z.string().trim().max(n).nullish().transform((s) => s || null);
const kayitSema = z.object({
  tur: z.enum(Object.keys(BAGLANTI_TURLERI) as [BaglantiTuru, ...BaglantiTuru[]]), ad: z.string().trim().min(1, "Ad yazın").max(60), acik: z.boolean().default(true),
  adres: metin(500), desen: metin(200), baslik: metin(60).refine((s) => !s || /^[\w-]+$/.test(s), "Anahtar başlığı harf, rakam ve tireden oluşur"),
  anahtar: metin(4000).refine((s) => !s || /^[\x20-\x7e]*$/.test(s), "Anahtarda Türkçe harf olamaz"), gizliAdres: metin(1000), anahtarSil: z.boolean().optional(),
});
async function oku<T>(c: Ctx, sema: z.ZodType<T>): Promise<T> {
  const r = sema.safeParse(await c.govde());
  if (!r.success) throw hata422(r.error.issues[0]?.message ?? "Bilgiler eksik");
  return r.data;
}
const kisa = (b: Baglanti) => ({ id: b.id, tur: b.tur, ad: b.ad, adres: b.adres, acik: b.acik, desen: b.ayar.desen ?? null, baslik: b.ayar.baslik ?? null });
function ozet(b: Baglanti): BaglantiOzeti {
  let s: Sir = {}, sirHata: string | null = null;
  try { s = sirCoz(b); } catch (e) { sirHata = (e as Error).message; }
  return { ...kisa(b), sirVar: [s.anahtar && "anahtar", s.gizliAdres && "gizliAdres", s.oauth?.belirtec && "giris"].filter((x): x is string => !!x), araclar: b.araclar.map(({ sema: _s, ...x }) => x), sohbetler: b.ayar.sohbetler ?? [],
    sonBasari: b.sonBasari?.toISOString() ?? null, sonHata: sirHata ?? b.sonHata, girisGerekli: mcpMi(b.tur) && !s.anahtar && /giriş istiyor/.test(b.sonHata ?? "") };
}
const iz = (c: Ctx, q: Parameters<typeof denetimYaz>[0], id: number, islemi: "EKLE" | "GÜNCELLE" | "SİL", eski: unknown, yeni: unknown) =>
  denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "baglanti", kayitId: id, islem: islemi, eski, yeni, ip: c.ip });
const yeniAnahtar = () => randomBytes(32).toString("base64url");
function sunucuAdresi(c: Ctx): string {
  const h = String(c.istek.headers.host ?? "");
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(h)) throw hata422("Sunucu adresi anlaşılamadı");
  return `${c.https ? "https" : "http"}://${h}`;
}

/** Var olan kayıt, süren MCP çağrısının arkasına girer: çağrının yenilediği belirteç ile yeni yazılan anahtar birbirini ezmesin. */
const kaydet = (c: Ctx, id: number | null): Promise<void> => (id === null ? kaydetSirada(c, null) : sirayla(id, () => kaydetSirada(c, id)));
async function kaydetSirada(c: Ctx, id: number | null): Promise<void> {
  const g = await oku(c, kayitSema), eski = id === null ? null : await baglantiBul(c.db, id);
  if (eski && eski.tur !== g.tur) throw hata422("Bağlantının türü değişmez; yenisini ekleyin");
  const alanlar = new Set(BAGLANTI_TURLERI[g.tur].alanlar.map((x) => x.ad));
  let adres = alanlar.has("adres") ? g.adres : null;
  if (alanlar.has("adres") && !adres) throw hata422(g.tur === "klasor" ? "Klasör yolunu yazın" : "Adresi yazın");
  if (adres) adres = g.tur === "klasor" ? klasorCoz(adres) : adresDenetle(adres);
  const s: Sir = eski ? sirDene(eski) : {}, tasindi = eski !== null && eski.adres !== adres;
  if (alanlar.has("gizliAdres") && g.gizliAdres) { s.gizliAdres = adresDenetle(g.gizliAdres); delete s.oauth; }
  if (alanlar.has("anahtar") && g.anahtar) { s.anahtar = g.anahtar; delete s.oauth; }
  else if (g.anahtarSil && BAGLANTI_TURLERI[g.tur].alanlar.some((x) => x.ad === "anahtar" && !x.zorunlu)) { delete s.anahtar; if (tasindi) delete s.oauth; }
  // Kayıtlı anahtar yalnız girildiği adrese gider
  else if (tasindi && mcpVeyaHttp(g.tur)) { if (s.anahtar) throw hata422("Adres değişti; anahtarı yeniden yazın"); delete s.oauth; }
  for (const x of BAGLANTI_TURLERI[g.tur].alanlar) if (x.gizli && x.zorunlu && !s[x.ad as "anahtar" | "gizliAdres"]) throw hata422(`${x.etiket} yazın`);
  const kanca = g.tur === "webhook" && !eski ? yeniAnahtar() : null;
  if ((await c.db.query("SELECT 1 FROM baglanti WHERE ad = $1 AND id <> $2", [g.ad, id ?? 0])).rowCount) throw hata422(`“${g.ad}” adında bir bağlantı zaten var`);
  const yeniId = await islem(c.db, async (q) => {
    const no = id ?? Number((await q.query<{ id: string }>("INSERT INTO baglanti (tur, ad, anahtar_ozeti) VALUES ($1,$2,$3) RETURNING id", [g.tur, g.ad, kanca && sha256Hex(kanca)])).rows[0]!.id);
    const yeniSunucu = tasindi || Boolean(g.gizliAdres);
    // Kapalıyken klasöre konan dosyalar açılınca olay olmaz; izleme o andan başlar
    const degisti = (g.tur === "klasor" && g.acik && eski?.acik === false) || tasindi || Boolean(g.anahtar || g.gizliAdres) || (eski?.ayar.desen ?? null) !== (alanlar.has("desen") ? g.desen : null);
    await q.query(`UPDATE baglanti SET ad = $2, adres = $3, sir = $4, acik = $5, ayar = ayar || $6::jsonb, son_hata = CASE WHEN $7 THEN NULL ELSE son_hata END, imlec = CASE WHEN $7 THEN '{}'::jsonb ELSE imlec END, araclar = CASE WHEN $8 THEN '[]'::jsonb ELSE araclar END, guncelleme = now() WHERE id = $1`,
      [no, g.ad, adres, Object.keys(s).length ? sirSifrele(no, s) : null, g.acik, JSON.stringify({ desen: alanlar.has("desen") ? g.desen : null, baslik: alanlar.has("baslik") ? g.baslik : null }), degisti, yeniSunucu]);
    await iz(c, q, no, id === null ? "EKLE" : "GÜNCELLE", eski ? kisa(eski) : undefined, { tur: g.tur, ad: g.ad, adres, acik: g.acik, desen: g.desen, baslik: g.baslik, anahtarDegisti: Boolean(g.anahtar || g.gizliAdres || g.anahtarSil) });
    return no;
  });
  jsonYanit(c.yanit, id === null ? 201 : 200, { id: yeniId, ...(kanca ? { adres: `${sunucuAdresi(c)}/api/kanca/${kanca}` } : {}) });
}
const mcpVeyaHttp = (t: BaglantiTuru): boolean => t === "mcp" || t === "http";
/** Anahtar dosyası kaybolmuşsa eski sır açılamaz; yeniden yazılabilsin diye boş sayılır. */
const sirDene = (b: Baglanti): Sir => { try { return sirCoz(b); } catch { return {}; } };

/** Şirket ağı (ve sunucunun kendisi, Tailscale); internetten gelen istek reddedilir. */
const IC_AG = new BlockList();
for (const [a, n] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8], ["169.254.0.0", 16], ["100.64.0.0", 10]] as const) IC_AG.addSubnet(a, n, "ipv4");
for (const [a, n] of [["fc00::", 7], ["fe80::", 10], ["::1", 128]] as const) IC_AG.addSubnet(a, n, "ipv6");
export function icAgdan(ip: string | null): boolean {
  const x = (ip ?? "").replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "");
  return x !== "" && IC_AG.check(x, isIPv6(x) ? "ipv6" : "ipv4");
}
const SAYAC = new Map<number, { an: number; n: number }>(), DAKIKADA = 120;
function hizSinirla(id: number): void {
  const an = Math.floor(Date.now() / 60_000), x = SAYAC.get(id);
  if (x?.an !== an) SAYAC.set(id, { an, n: 1 });
  else if (++x.n > DAKIKADA) throw new HttpHatasi(429, "cok-istek", `Dakikada en çok ${DAKIKADA} çağrı`);
}

const kacis = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sayfa = (baslik: string, mesaj: string) => `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${kacis(baslik)}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a}main{max-width:26rem;padding:1.5rem;background:#fff;border:1px solid #e2e8f0;border-radius:.5rem}h1{font-size:1.1rem;margin:0 0 .5rem}p{margin:0}@media(prefers-color-scheme:dark){body{background:#0f172a;color:#e2e8f0}main{background:#1e293b;border-color:#334155}}</style></head><body><main><h1>${kacis(baslik)}</h1><p>${kacis(mesaj)}</p></main></body></html>`;

export const disBaglantiRotalari: Rota[] = [
  {
    yontem: "GET", desen: KOK, izin,
    async yurut(c) {
      const g = await baglantiSatiriOku(c.db);
      jsonYanit(c.yanit, 200, { liste: (await baglantilar(c.db)).map(ozet), google: { durum: g?.durum ?? "BAGLI_DEGIL", hesap: g?.hesap_eposta ?? null, servisler: servisleriNormallestir(g?.etkin_servisler), izinEksik: g?.durum === "BAGLI" && g.kapsamlar.length ? TUM_SERVISLER.filter((x) => servisleriNormallestir(g.etkin_servisler)[x] && !g.kapsamlar.includes(SERVIS_KAPSAM[x])) : [] } });
    },
  },
  { yontem: "POST", desen: KOK, izin, yurut: (c) => kaydet(c, null) },
  { yontem: "PUT", desen: `${KOK}/:id`, izin, yurut: (c) => kaydet(c, sayiParam(c.params.id)) },
  {
    yontem: "DELETE", desen: `${KOK}/:id`, izin,
    async yurut(c) {
      const b = await baglantiBul(c.db, sayiParam(c.params.id));
      await islem(c.db, async (q) => { await q.query("DELETE FROM baglanti WHERE id = $1", [b.id]); await iz(c, q, b.id, "SİL", kisa(b), undefined); });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "POST", desen: `${KOK}/:id/dene`, izin,
    async yurut(c) {
      const b = await baglantiBul(c.db, sayiParam(c.params.id)), bas = performance.now();
      const yaz = (hata: string | null) => (b.tur === "webhook" ? Promise.resolve() : cagriYaz(c.db, { baglanti: b, tur: b.tur, islem: "Deneme", yazan: false, kullanici: c.kimlik!.kullaniciAdi, ozet: "", hata, ms: performance.now() - bas }));
      try { const mesaj = await dene(c, b); await yaz(null); jsonYanit(c.yanit, 200, { tamam: true, mesaj, girisGerekli: false }); } catch (e) {
        if (!(e instanceof HttpHatasi)) throw e;
        await yaz(e.message);
        jsonYanit(c.yanit, 200, { tamam: false, mesaj: e.message, girisGerekli: e.kod === GIRIS_GEREKLI });
      }
    },
  },
  {
    // Aracın "veri değiştirir" işareti: sunucu bildirmediyse yazan sayılır, yönetici düzeltebilir
    yontem: "PUT", desen: `${KOK}/:id/arac`, izin,
    async yurut(c) {
      const id = sayiParam(c.params.id), g = await oku(c, z.object({ ad: z.string().min(1).max(200), yazan: z.boolean() }));
      await islem(c.db, async (q) => {
        const l = (await q.query<{ araclar: Baglanti["araclar"] }>("SELECT araclar FROM baglanti WHERE id = $1 FOR UPDATE", [id])).rows[0]?.araclar ?? [], t = l.find((x) => x.ad === g.ad);
        if (!t) throw hata422("Araç bulunamadı; araçları yenileyin");
        await q.query("UPDATE baglanti SET araclar = $2 WHERE id = $1", [id, JSON.stringify(l.map((x) => (x.ad === g.ad ? { ...x, yazan: g.yazan, elle: true } : x)))]);
        await iz(c, q, id, "GÜNCELLE", { arac: g.ad, yazan: t.yazan }, g);
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "PUT", desen: `${KOK}/:id/sohbet`, izin,
    async yurut(c) {
      const id = sayiParam(c.params.id), g = await oku(c, z.object({ id: z.string().min(1).max(40), izinli: z.boolean() }));
      await islem(c.db, async (q) => {
        const r = (await q.query<{ ayar: Baglanti["ayar"] }>("SELECT ayar FROM baglanti WHERE id = $1 FOR UPDATE", [id])).rows[0], x = r?.ayar.sohbetler?.find((y) => y.id === g.id);
        if (!r || !x) throw hata422("Sohbet bulunamadı");
        const eski = { sohbet: x.ad, izinli: x.izinli }; x.izinli = g.izinli;
        await q.query("UPDATE baglanti SET ayar = $2 WHERE id = $1", [id, JSON.stringify(r.ayar)]);
        await iz(c, q, id, "GÜNCELLE", eski, { sohbet: x.ad, izinli: g.izinli });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "POST", desen: `${KOK}/:id/yeni-adres`, izin,
    async yurut(c) {
      const b = await baglantiBul(c.db, sayiParam(c.params.id)), a = yeniAnahtar();
      if (b.tur !== "webhook") throw hata422("Yalnız webhook bağlantısının adresi yenilenir");
      await islem(c.db, async (q) => { await q.query("UPDATE baglanti SET anahtar_ozeti = $2 WHERE id = $1", [b.id, sha256Hex(a)]); await iz(c, q, b.id, "GÜNCELLE", undefined, { ad: b.ad, adresYenilendi: true }); });
      jsonYanit(c.yanit, 200, { adres: `${sunucuAdresi(c)}/api/kanca/${a}` });
    },
  },
  {
    yontem: "POST", desen: `${KOK}/:id/giris`, izin,
    async yurut(c) {
      const b = await baglantiBul(c.db, sayiParam(c.params.id));
      if (!mcpMi(b.tur)) throw hata422("Bu bağlantı girişle değil anahtarla çalışır");
      const adres = await girisBaslat(c.db, b.id, `${sunucuAdresi(c)}/api/baglanti/donus`);
      if (!adres) { await mcpAraclari(c.db, b.id); await durumYaz(c.db, b.id, null); }
      jsonYanit(c.yanit, 200, { adres });
    },
  },
  {
    yontem: "GET", desen: `${KOK}/cagrilar`, izin,
    async yurut(c) {
      const id = Number(c.sorgu.get("baglanti")) || null, tur = c.sorgu.get("tur");
      const r = await c.db.query("SELECT id, zaman, baglanti, tur, islem, yazan, kullanici, ozet, tamam, hata, ms FROM baglanti_gunlugu WHERE ($1::bigint IS NULL OR baglanti_id = $1) AND ($2::text IS NULL OR tur = $2) ORDER BY id DESC LIMIT 200", [id, tur]);
      jsonYanit(c.yanit, 200, { liste: r.rows.map((x) => ({ ...x, id: Number(x.id) })) as BaglantiCagrisi[] });
    },
  },
  {
    // Oturum çerezi SameSite=Strict olduğundan dönüşte gelmez; güvenlik tek kullanımlık 256 bit `state` ve PKCE ile sağlanır
    yontem: "GET", desen: "/api/baglanti/donus", oturum: false,
    async yurut(c) {
      let baslik = "Bağlandı", m = "Bu sekmeyi kapatıp programa dönebilirsiniz.", durum = 200;
      try { const b = await girisBitir(c.db, c.sorgu); await durumYaz(c.db, b.id, null); baslik = `${b.ad} bağlandı`; } catch (e) {
        if (!(e instanceof HttpHatasi)) c.log("uyari", "bağlantı girişi bitirilemedi", { hata: (e as Error).message });
        baslik = "Bağlantı kurulamadı"; m = e instanceof HttpHatasi ? e.message : "Beklenmeyen hata; yeniden deneyin."; durum = 400;
      }
      c.yanit.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
      c.yanit.writeHead(durum, { "content-type": "text/html; charset=utf-8" });
      c.yanit.end(sayfa(baslik, m));
    },
  },
  {
    yontem: "POST", desen: "/api/kanca/:anahtar", oturum: false,
    async yurut(c) {
      if (!icAgdan(c.ip)) throw new HttpHatasi(403, "ag-disi", "Webhook yalnız şirket ağından çağrılır");
      const b = (await c.db.query<{ id: string; ad: string }>("SELECT id, ad FROM baglanti WHERE anahtar_ozeti = $1 AND tur = 'webhook' AND acik", [sha256Hex(c.params.anahtar!)])).rows[0];
      if (!b) throw new HttpHatasi(404, "bulunamadi", "Webhook adresi geçersiz ya da kapalı");
      const id = Number(b.id); hizSinirla(id);
      const g = await c.govde(), tekil = String(c.istek.headers["idempotency-key"] ?? "").slice(0, 200) || c.istekId;
      await olayEkle(c.db, id, "webhook", `${id}:${tekil}`, { ...duzKayit(g), baglanti: b.ad, govde: kisalt(JSON.stringify(g)) });
      await durumYaz(c.db, id, null);
      jsonYanit(c.yanit, 202, { tamam: true });
    },
  },
];
