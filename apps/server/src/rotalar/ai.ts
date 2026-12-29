/**
 * Yapay zekâ asistanı: sohbet uçları. Model bağlantısı `packages/ai`, araçlar `ai/araclar.ts`.
 * İki çalışma biçimi vardır: "hizli" (turCalistir) ve uzun işler için "ajan" (Claude Agent); araçlar, yetki ve süzgeç ortaktır.
 * Kullanıcının yazdığı ileti de TC ve IBAN'dan arındırılıp öyle saklanır ve gönderilir.
 * Yanıt satır satır JSON akar: {t:"sohbet"|"metin"|"arac"|"gorsel"|"altGorev"|"bitti"|"hata", ...}. İstemci bağlantıyı kapatırsa model isteği de kesilir.
 */
import { claudeAjani, claudeSaglayici, dusunceleriAt, metinSuz, SaglayiciHatasi, skilleriOku, turCalistir, VARSAYILAN_MODEL, type AracCagrisi, type Ajan, type Blok, type Kullanim, type Mesaj, type Saglayici, type Skill } from "@bordro/ai";
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import { AJAN_ARACLARI, ARAC_TANIMLARI, ARACLAR, aracGorseli, aracYurut, istanbulGunu, type Gorsel } from "../ai/araclar.js";
import { EN_COK_GORUNTU, GORUNTU_SINIRI, goruntuAl, goruntuBeklet, goruntuBirak, goruntuSuz } from "../ai/goruntu.js";
import { yonerge } from "../ai/yonerge.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi } from "../kimlik.js";
import { govdeOku } from "./yukleme.js";
import { sorguSema } from "../rpc/model.js";
import type { Ctx, Rota } from "../sunucu.js";

/** Anahtar yoksa null; program asistansız çalışır. */
export function ortamSaglayicisi(env = process.env): Saglayici | null {
  const anahtar = env.TT_ANTHROPIC_API_KEY?.trim(), model = env.TT_AI_MODEL?.trim() || undefined;
  const belirtec = env.TT_CLAUDE_OAUTH_TOKEN?.trim();
  const uyelik = belirtec ? { kullanici: env.TT_AI_UYELIK_KULLANICI?.trim() || "admin", ajan: claudeAjani({ kimlik: { uyelik: belirtec }, model: model ?? VARSAYILAN_MODEL }) } : undefined;
  if (anahtar) return { ...claudeSaglayici({ anahtar, model }), uyelik };
  return uyelik ? { model: model ?? VARSAYILAN_MODEL, uyelik, yalnizUyelik: true, uret: () => Promise.reject(new SaglayiciHatasi("anahtar", "Bu biçim için API anahtarı gerekir.")) } : null;
}

/** Bu kullanıcının asistanı: üyelik sahibinin uzun işleri üyelikle, herkesin geri kalanı API anahtarıyla. */
function kisininAi(c: Ctx): { ai: Saglayici | null; hizli: boolean; ajan: Ajan | undefined; uyelikle: boolean } {
  const ai = c.ai, uyelikle = ai?.uyelik !== undefined && ai.uyelik.kullanici.toLowerCase() === c.kimlik!.kullaniciAdi.toLowerCase();
  const hizli = ai !== null && !ai.yalnizUyelik, ajan = uyelikle ? ai!.uyelik!.ajan : hizli ? ai.ajan : undefined;
  return { ai: hizli || ajan ? ai : null, hizli, ajan, uyelikle };
}

let skillBellegi: Skill[] | null = null;
const skiller = (): Skill[] => (skillBellegi ??= skilleriOku());

const izin = "ai.kullan";
const GECMIS_SINIRI = 1_500_000;
const RET_METNI = "Yapay zekâ servisi bu isteği yanıtlamadı. Soruyu başka türlü sorabilirsiniz.";
const mesgul = new Set<number>();
/** Her uzun iş ayrı bir süreçtir (birkaç yüz MB bellek); sunucu boğulmasın. */
const EN_COK_AJAN = 3;
let calisanAjan = 0;

const EN_COK_SOHBET_GORUNTUSU = 20;

/** Açık ekrandaki seçimler. Şimdilik yalnız Veri Modeli bildirir; ekran bilgisi bozuksa soru yine yanıtlanır, bilgi atılır. */
const ekranSema = z.object({
  sekme: z.string().max(40), sorgu: sorguSema.optional(), gorunum: z.string().max(20).optional(), tumFirmalar: z.boolean().optional(),
  kayitliSorgu: z.string().max(200).nullish(), satirSayisi: z.number().int().nullish(), calisiyor: z.boolean().optional(), hata: z.string().max(4000).nullish(),
});
const EN_COK_DEGER = 30;
function ekranOzeti(e: z.infer<typeof ekranSema>): object {
  const filtreler = e.sorgu?.filtreler?.map((f) => (Array.isArray(f.deger) && f.deger.length > EN_COK_DEGER ? { ...f, deger: f.deger.slice(0, EN_COK_DEGER), not: `${f.deger.length} değerin ilk ${EN_COK_DEGER} tanesi` } : f));
  return { ...e, ...(e.sorgu ? { sorgu: { ...e.sorgu, ...(filtreler ? { filtreler } : {}) } } : {}) };
}

const istekSema = z.object({
  sohbetId: z.number().int().positive().nullish(),
  metin: z.string().trim().min(1).max(20_000),
  bicim: z.enum(["hizli", "ajan"]).default("hizli"),
  sayfa: z.string().max(60).nullish(),
  firmaId: z.number().int().positive().nullish(),
  ekran: ekranSema.nullish().catch(null),
  goruntuler: z.array(z.uuid()).max(EN_COK_GORUNTU).default([]),
});

async function sohbetSahibi(c: Ctx, id: number): Promise<{ id: number; baslik: string }> {
  const r = (await c.db.query<{ id: number; baslik: string }>("SELECT id, baslik FROM ai_sohbet WHERE id = $1 AND kullanici_id = $2", [id, c.kimlik!.kullaniciId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Sohbet bulunamadı");
  return { ...r, id: Number(r.id) };
}

/** Asistanın baktığı kaynaklar; aynı kaynak bir kez. */
const aracBilgisi = (bloklar: readonly Blok[]) => bloklar.filter((b) => b.type === "tool_use" && Object.hasOwn(ARACLAR, String(b.name))).map((b) => { const a = ARACLAR[String(b.name)]!; return { etiket: a.etiket, sayfa: a.sayfa }; });
/** Grafikler ve hazırlanan ekranlar; hata dönen çağrı gösterilmez. */
const gorselBilgisi = (bloklar: readonly Blok[], hatali: ReadonlySet<string>): Gorsel[] => bloklar.filter((b) => b.type === "tool_use" && !hatali.has(String(b.id))).map((b) => aracGorseli(String(b.name), b.input)).filter((g) => g !== null);
const goruntuler = (bloklar: readonly Blok[]): Blok[] => bloklar.filter((b) => b.type === "image");
const gorunenMetin = (bloklar: readonly Blok[]): string => bloklar.filter((b) => b.type === "text").map((b) => String(b.text)).join("");

async function iletiMetni(c: Ctx, g: z.infer<typeof istekSema>, metin: string): Promise<Blok[]> {
  const k = c.kimlik!;
  if (g.firmaId) c.firmaKontrol(g.firmaId);
  const firma = g.firmaId ? (await c.db.query<{ kod: string; unvan: string }>("SELECT kod, unvan FROM firma WHERE id = $1", [g.firmaId])).rows[0] : null;
  const saat = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const baglam = { bugun: istanbulGunu(), saat, kullanici: k.adSoyad, acikEkran: g.sayfa ?? "bilinmiyor", secilenFirma: firma ? { firmaId: g.firmaId, kod: firma.kod, unvan: firma.unvan } : "Tüm firmalar", ...(g.ekran ? { ekran: ekranOzeti(g.ekran) } : {}) };
  const komut = /^\/([a-z]+)(?=\s|$)/.exec(metin)?.[1], skill = komut ? skiller().find((s) => s.komut === komut) : undefined;
  return [
    { type: "text", text: `<program>${metinSuz(JSON.stringify(baglam))}</program>` },
    ...(skill ? [{ type: "text", text: `<skill ad="${skill.ad}">\n${skill.metin}\n</skill>` }] : []),
    ...g.goruntuler.map((id): Blok => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: goruntuAl(k.kullaniciId, id) } })),
    { type: "text", text: metin },
  ];
}

async function sohbet(c: Ctx): Promise<void> {
  const r = istekSema.safeParse(await c.govde());
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "İleti boş ya da çok uzun");
  const { ai, hizli, ajan: kisiAjani } = kisininAi(c), g = r.data, k = c.kimlik!;
  if (!ai) throw new HttpHatasi(503, "ai-kapali", "Asistan bu hesap için açık değil");
  if (!hizli) g.bicim = "ajan";
  const ajan = g.bicim === "ajan" ? kisiAjani : undefined;
  if (g.bicim === "ajan" && !ajan) throw new HttpHatasi(503, "ajan-yok", "Uzun iş biçimi bu sunucuda yok");
  if (ajan && calisanAjan >= EN_COK_AJAN) throw new HttpHatasi(429, "ajan-dolu", "Şu an başka uzun işler sürüyor. Biri bitince yeniden deneyin.");
  const metin = metinSuz(g.metin), bloklar = await iletiMetni(c, g, metin);

  const id = g.sohbetId ? (await sohbetSahibi(c, g.sohbetId)).id
    : Number((await c.db.query<{ id: number }>("INSERT INTO ai_sohbet (kullanici_id, baslik) VALUES ($1, $2) RETURNING id", [k.kullaniciId, metin.replace(/\s+/g, " ").slice(0, 70)])).rows[0]!.id);
  if (mesgul.has(id)) throw new HttpHatasi(409, "mesgul", "Bu sohbette önceki yanıt sürüyor");
  mesgul.add(id);
  if (ajan) calisanAjan++;

  const iptal = new AbortController(), baslangic = Date.now(), kullanim = { girdi: 0, cikti: 0, onbellek: 0 }, kullanilan: string[] = [];
  let model = ai.model, durum = "hata", ilk = 0;
  const yaz = (o: object): void => { if (!c.yanit.destroyed) c.yanit.write(`${JSON.stringify(o)}\n`); };
  c.yanit.once("close", () => { if (!c.yanit.writableFinished) iptal.abort(); });
  try {
    const gecmis: Mesaj[] = (await c.db.query<{ rol: Mesaj["role"]; icerik: Blok[] }>("SELECT rol, icerik FROM ai_mesaj WHERE sohbet_id = $1 AND icerik IS NOT NULL ORDER BY id", [id])).rows.map((m) => ({ role: m.rol, content: m.icerik }));
    const eskiGoruntuler = gecmis.flatMap((m) => goruntuler(m.content));
    if (eskiGoruntuler.length + g.goruntuler.length > EN_COK_SOHBET_GORUNTUSU) throw new HttpHatasi(422, "sohbet-uzun", `Bir sohbete en çok ${EN_COK_SOHBET_GORUNTUSU} görüntü eklenebilir. Yeni bir sohbet açın.`);
    if (JSON.stringify(gecmis, (a, v) => (a === "data" ? "" : v)).length > GECMIS_SINIRI) throw new HttpHatasi(422, "sohbet-uzun", "Bu sohbet çok uzadı. Yeni bir sohbet açın.");
    const ekle = async (m: Mesaj, gorunen: string | null): Promise<number> => {
      const s = await c.db.query<{ id: number }>("WITH s AS (UPDATE ai_sohbet SET son_mesaj = now() WHERE id = $1) INSERT INTO ai_mesaj (sohbet_id, rol, icerik, metin) VALUES ($1, $2, $3, $4) RETURNING id", [id, m.role, JSON.stringify(m.content), gorunen]);
      return Number(s.rows[0]!.id);
    };
    ilk = await ekle({ role: "user", content: bloklar }, metin);
    goruntuBirak(g.goruntuler);

    c.yanit.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
    yaz({ t: "sohbet", id });
    const ortak = {
      sistem: yonerge(skiller()), sinyal: iptal.signal,
      metin: (p: string) => yaz({ t: "metin", p }),
      aracYurut: async (cagri: AracCagrisi) => {
        kullanilan.push(cagri.ad);
        for (const a of aracBilgisi([{ type: "tool_use", name: cagri.ad }])) yaz({ t: "arac", ...a });
        const s = await aracYurut(c, skiller(), cagri), gorsel = s.hata ? null : aracGorseli(cagri.ad, cagri.girdi);
        if (gorsel) yaz({ t: "gorsel", gorsel });
        return s;
      },
    };
    const kaydet = async (yeni: Mesaj[], y: { model: string; kullanim: Kullanim }): Promise<void> => {
      model = y.model;
      for (const a of ["girdi", "cikti", "onbellek"] as const) kullanim[a] += y.kullanim[a];
      for (const m of yeni) await ekle(m, m.role === "assistant" ? gorunenMetin(m.content) || null : null);
    };
    const uzunIs = async (a: Ajan) => {
      const onceki = (await c.db.query<{ rol: Mesaj["role"]; metin: string }>("SELECT rol, metin FROM ai_mesaj WHERE sohbet_id = $1 AND id < $2 AND icerik IS NOT NULL AND metin IS NOT NULL ORDER BY id", [id, ilk])).rows;
      const s = await a.calistir({ ...ortak, araclar: AJAN_ARACLARI, onceki, ileti: bloklar, oncekiGoruntuler: eskiGoruntuler.slice(-EN_COK_GORUNTU), altGorev: (ad) => yaz({ t: "altGorev", ad }) });
      await kaydet(s.mesajlar, s);
      return s;
    };
    const sonuc = ajan ? await uzunIs(ajan) : await turCalistir({
      ...ortak, saglayici: ai, araclar: ARAC_TANIMLARI, gecmis: [...gecmis, { role: "user", content: bloklar }], kaydet,
      async dusunceAtildi() {
        const s = (await c.db.query<{ id: number; icerik: Blok[] }>("SELECT id, icerik FROM ai_mesaj WHERE sohbet_id = $1 AND rol = 'assistant' AND icerik IS NOT NULL", [id])).rows;
        for (const m of s) {
          const y = dusunceleriAt([{ role: "assistant", content: m.icerik }])[0];
          await c.db.query("UPDATE ai_mesaj SET icerik = $2 WHERE id = $1", [m.id, y ? JSON.stringify(y.content) : null]);
        }
      },
    });
    durum = sonuc.durma;
    if (sonuc.durma === "ret") {
      // Reddedilen tur modele yeniden gönderilmez; ekranda kalır.
      await islem(c.db, async (q) => {
        await q.query("UPDATE ai_mesaj SET icerik = NULL WHERE sohbet_id = $1 AND id >= $2", [id, ilk]);
        await q.query("INSERT INTO ai_mesaj (sohbet_id, rol, metin) VALUES ($1, 'assistant', $2)", [id, RET_METNI]);
      });
    }
    yaz({ t: "bitti", durma: sonuc.durma, ...(sonuc.durma === "ret" ? { mesaj: RET_METNI } : {}) });
  } catch (e) {
    if (e instanceof HttpHatasi) throw e;
    if (iptal.signal.aborted) durum = "durduruldu";
    else {
      const bilinen = e instanceof SaglayiciHatasi;
      durum = bilinen ? e.kod : "hata";
      c.log("hata", "asistan yanıtı tamamlanamadı", { istekId: c.istekId, neden: durum, hata: bilinen ? e.message : (e as Error).message });
      if (!c.yanit.headersSent) throw e;
      yaz({ t: "hata", mesaj: bilinen ? e.message : "Yanıt tamamlanamadı. Yeniden deneyin." });
    }
  } finally {
    mesgul.delete(id);
    if (ajan) calisanAjan--;
    if (ilk) await c.db.query("INSERT INTO ai_kayit (kullanici, sohbet_id, bicim, model, durum, araclar, girdi, cikti, onbellek, sure_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [k.kullaniciAdi, id, g.bicim, model, durum, kullanilan, kullanim.girdi, kullanim.cikti, kullanim.onbellek, Date.now() - baslangic]).catch((e) => c.log("hata", "asistan kullanım kaydı yazılamadı", { istekId: c.istekId, hata: (e as Error).message }));
  }
  if (!c.yanit.destroyed) c.yanit.end();
}

export const aiRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/ai/durum", izin,
    async yurut(c) { const { ai, hizli, ajan, uyelikle } = kisininAi(c); jsonYanit(c.yanit, 200, { hazir: ai !== null, ajan: ajan !== undefined, yalnizAjan: ai !== null && !hizli, uyelikle, model: ai?.model ?? null, komutlar: skiller().filter((s) => s.komut).map((s) => ({ komut: s.komut, baslik: s.baslik, aciklama: s.aciklama.split(/(?<=\.)\s/)[0] })) }); },
  },
  {
    yontem: "GET", desen: "/api/ai/sohbetler", izin,
    async yurut(c) {
      const r = await c.db.query("SELECT id::int AS id, baslik, son_mesaj AS son FROM ai_sohbet WHERE kullanici_id = $1 ORDER BY son_mesaj DESC LIMIT 100", [c.kimlik!.kullaniciId]);
      jsonYanit(c.yanit, 200, { liste: r.rows });
    },
  },
  {
    yontem: "GET", desen: "/api/ai/sohbetler/:id", izin,
    async yurut(c) {
      const s = await sohbetSahibi(c, sayiParam(c.params.id));
      const r = await c.db.query<{ rol: string; icerik: Blok[] | null; metin: string | null }>("SELECT rol, icerik, metin FROM ai_mesaj WHERE sohbet_id = $1 ORDER BY id", [s.id]);
      // Araç sonucu taşıyan ara iletiler ekranda yer almaz.
      const hatali = new Set(r.rows.flatMap((m) => m.icerik ?? []).filter((b) => b.type === "tool_result" && b.is_error).map((b) => String(b.tool_use_id)));
      const mesajlar = r.rows.map((m) => ({ rol: m.rol, metin: m.metin ?? "", araclar: aracBilgisi(m.icerik ?? []), gorseller: gorselBilgisi(m.icerik ?? [], hatali), goruntuler: goruntuler(m.icerik ?? []).map((b) => String((b.source as { data: string }).data)) })).filter((m) => m.metin || m.araclar.length);
      jsonYanit(c.yanit, 200, { id: s.id, baslik: s.baslik, mesajlar });
    },
  },
  {
    yontem: "DELETE", desen: "/api/ai/sohbetler/:id", izin,
    async yurut(c) {
      const s = await sohbetSahibi(c, sayiParam(c.params.id));
      if (mesgul.has(s.id)) throw new HttpHatasi(409, "mesgul", "Yanıt sürerken sohbet silinemez");
      await islem(c.db, async (q) => {
        await q.query("DELETE FROM ai_sohbet WHERE id = $1", [s.id]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_sohbet", kayitId: s.id, islem: "SİL", ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  { yontem: "POST", desen: "/api/ai/sohbet", izin, yurut: sohbet },
  {
    // Gövde PNG'nin kendisidir. Yanıttaki görüntü karartılmıştır; modele yalnız o gider.
    yontem: "POST", desen: "/api/ai/goruntu", izin,
    async yurut(c) {
      if (!kisininAi(c).ai) throw new HttpHatasi(503, "ai-kapali", "Asistan bu hesap için açık değil");
      const { jpeg, gizlenen } = await goruntuSuz(await govdeOku(c, GORUNTU_SINIRI));
      jsonYanit(c.yanit, 200, { id: goruntuBeklet(c.kimlik!.kullaniciId, jpeg), veri: jpeg.toString("base64"), gizlenen });
    },
  },
];
