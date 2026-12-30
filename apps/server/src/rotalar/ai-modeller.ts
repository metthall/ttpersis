/**
 * AI > Modeller ekranının uçları (`ai.yonet`). Anahtar yalnız yazılır, hiçbir yanıtta dönmez; ekran yalnız "kayıtlı" olduğunu bilir.
 * ChatGPT uçları ayrıca üyelik sahibinin hesabını ister: oturum kişiseldir, başka yönetici göremez, kapatamaz.
 */
import { claudeModelleri, openaiModelleri, SaglayiciHatasi, turCalistir } from "@bordro/ai";
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import { HAFIF_BAGLAM } from "../ai/hafif.js";
import { anahtariCoz, baglantilar, baglantiSaglayicisi, hafifMi, sahibiMi, TURLER, uyelikSahibi, type AiBaglanti } from "../ai/modeller.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { alanSifrele } from "../kaynak/gizli.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const izin = "ai.yonet";
const DENEME_SURESI = 4 * 60_000;
/** Yönerge, araç tanımları ve birkaç araç sonucu bundan küçük pencereye sığmaz. */
const EN_AZ_BAGLAM = 32_768;

const adresSema = z.string().trim().max(300).transform((s, c) => {
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw new Error();
    return u.pathname === "/" ? `${u.origin}/v1` : u.href.replace(/\/+$/, "");
  } catch { c.addIssue({ code: "custom", message: "Adres http:// ya da https:// ile başlamalı, örneğin http://192.168.1.20:11434" }); return z.NEVER; }
});
const anahtarSema = z.string().trim().max(500).regex(/^[\x21-\x7e]*$/, "Anahtarda boşluk ya da Türkçe harf olamaz").nullish().transform((s) => s || null);
const servisSema = z.object({ tur: z.enum(TURLER), adres: adresSema.nullish(), anahtar: anahtarSema });
const kayitSema = servisSema.extend({ ad: z.string().trim().min(1, "Ad yazın").max(60), modeller: z.array(z.string().trim().min(1).max(200)).min(1, "En az bir model seçin").max(40).transform((l) => [...new Set(l)]), etkin: z.boolean().default(true) });

async function oku<T>(c: Ctx, sema: z.ZodType<T>): Promise<T> {
  const r = sema.safeParse(await c.govde());
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", r.error.issues[0]?.message ?? "Bilgiler eksik");
  return r.data;
}
async function bul(c: Ctx, id: number): Promise<AiBaglanti> {
  const b = (await baglantilar(c.db, id))[0];
  if (!b) throw new HttpHatasi(404, "bulunamadi", "Bağlantı bulunamadı");
  return b;
}
/** Kullanılacak anahtar: yeni yazılan ya da kayıtlı olan. Kayıtlı anahtar yalnız kendi servisine ve adresine gider. */
function servis(g: z.infer<typeof servisSema>, eski: AiBaglanti | null): { adres: string | null; anahtar: string | null } {
  const adres = g.tur === "yerel" ? g.adres ?? null : null;
  if (g.tur === "yerel" && !adres) throw new HttpHatasi(422, "adres-gerekli", "Yerel modelin adresini yazın");
  const ayni = eski !== null && eski.tur === g.tur && eski.adres === adres;
  if (!g.anahtar && eski?.anahtar && !ayni) throw new HttpHatasi(422, "anahtar-gerekli", "Servis ya da adres değişti; anahtarı yeniden yazın");
  const anahtar = g.anahtar ?? (ayni ? anahtariCoz(eski) ?? null : null);
  if (g.tur !== "yerel" && !anahtar) throw new HttpHatasi(422, "anahtar-gerekli", "Anahtarı yazın");
  return { adres, anahtar };
}
const gorunen = (b: AiBaglanti) => ({ id: b.id, tur: b.tur, ad: b.ad, adres: b.adres, modeller: b.modeller, etkin: b.etkin, anahtarVar: b.anahtar !== null });
/** Model servisinin hatası programın hatası değildir: anlaşılır iletiyle 422 döner. */
async function servisten<T>(is: () => Promise<T>): Promise<T> {
  try { return await is(); } catch (e) { if (e instanceof SaglayiciHatasi) throw new HttpHatasi(422, `ai-${e.kod}`, e.message); throw e; }
}

async function kaydet(c: Ctx, id: number | null): Promise<void> {
  const g = await oku(c, kayitSema), eski = id === null ? null : await bul(c, id);
  const { adres, anahtar } = await servisten(async () => servis(g, eski));
  const yeniId = await islem(c.db, async (q) => {
    const alanlar = [g.tur, g.ad, adres, g.modeller, g.etkin];
    const no = id ?? Number((await q.query<{ id: number }>("INSERT INTO ai_baglanti (tur, ad, adres, modeller, etkin) VALUES ($1,$2,$3,$4,$5) RETURNING id", alanlar)).rows[0]!.id);
    if (id !== null) await q.query("UPDATE ai_baglanti SET tur=$2, ad=$3, adres=$4, modeller=$5, etkin=$6, guncelleme=now() WHERE id=$1", [id, ...alanlar]);
    if (g.anahtar || eski === null) await q.query("UPDATE ai_baglanti SET anahtar=$2 WHERE id=$1", [no, anahtar === null ? null : alanSifrele(anahtar, `ai:${no}`)]);
    const yeni = gorunen({ id: no, tur: g.tur, ad: g.ad, adres, modeller: g.modeller, etkin: g.etkin, anahtar });
    await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_baglanti", kayitId: no, islem: id === null ? "EKLE" : "GÜNCELLE", eski: eski ? gorunen(eski) : undefined, yeni: { ...yeni, anahtarDegisti: Boolean(g.anahtar) }, ip: c.ip });
    return no;
  });
  jsonYanit(c.yanit, id === null ? 201 : 200, { id: yeniId });
}

/** Ollama modeli yükledikten sonra pencere boyunu bildirir; başka servislerde null. */
async function ollamaBaglami(adres: string, model: string): Promise<number | null> {
  try {
    const r = await fetch(new URL("/api/ps", adres), { signal: AbortSignal.timeout(5_000) });
    const l = (await r.json() as { models?: Array<{ name?: string; model?: string; context_length?: number }> }).models ?? [];
    return l.find((m) => [m.name, m.model].some((x) => x === model || x === `${model}:latest`))?.context_length ?? null;
  } catch { return null; }
}

/** Gerçek bir soru sorar: model hem araç çağırabilmeli hem sonucu yanıta taşıyabilmeli. Programdan veri gitmez. */
async function dene(c: Ctx): Promise<void> {
  const b = await bul(c, sayiParam(c.params.id)), { model } = await oku(c, z.object({ model: z.string().min(1).max(200) }));
  if (!b.modeller.includes(model)) throw new HttpHatasi(422, "model-yok", "Bu model bağlantıda seçili değil");
  const iptal = new AbortController(), saat = setTimeout(() => iptal.abort(), DENEME_SURESI), baslangic = Date.now();
  c.yanit.once("close", () => iptal.abort());
  let cagrildi = false, metin = "";
  try {
    await servisten(() => turCalistir({
      saglayici: baglantiSaglayicisi(b, model), sinyal: iptal.signal, metin: (p) => { metin += p; }, kaydet: async () => {}, dusunceAtildi: async () => {},
      sistem: "Kısa yanıt ver.", araclar: [{ ad: "parola_oku", aciklama: "Günün sözcüğünü verir.", girdi: { type: "object", properties: {} } }],
      gecmis: [{ role: "user", content: [{ type: "text", text: "parola_oku aracını çağır ve sana verdiği sözcüğü aynen yaz." }] }],
      aracYurut: async () => { cagrildi = true; return { metin: "KARANFIL47", hata: false }; },
    }));
  } catch (e) {
    if (iptal.signal.aborted && !c.yanit.destroyed) throw new HttpHatasi(422, "ai-yavas", "Model dört dakikada yanıt vermedi. Bu bilgisayar için büyük olabilir.");
    throw e;
  } finally { clearTimeout(saat); }
  const baglam = b.tur === "yerel" ? await ollamaBaglami(b.adres!, model) : null, enAz = hafifMi(b) ? HAFIF_BAGLAM : EN_AZ_BAGLAM;
  const uyarilar = [
    ...(!cagrildi ? ["Model aracı çağırmadı. Programın verisini okuyamaz, asistan için uygun değil."] : !metin.includes("KARANFIL47") ? ["Model aracı çağırdı ama sonucu yanıtına yazmadı. Yanıtları güvenilir olmayabilir."] : []),
    ...(baglam !== null && baglam < enAz ? [`Modelin okuma penceresi ${baglam.toLocaleString("tr-TR")}. Asistan için en az ${enAz.toLocaleString("tr-TR")} gerekir: modelin çalıştığı bilgisayarda OLLAMA_CONTEXT_LENGTH ayarını ${enAz} yapıp Ollama'yı yeniden başlatın.`] : []),
  ];
  jsonYanit(c.yanit, 200, { uygun: uyarilar.length === 0, uyarilar, sureMs: Date.now() - baslangic });
}

function sahip(c: Ctx): void {
  if (!sahibiMi(c.kimlik!.kullaniciAdi)) throw new HttpHatasi(403, "uyelik-sahibi-degil", "ChatGPT üyeliğini yalnız sahibinin hesabı yönetebilir");
}

export const aiModelRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/ai/baglantilar", izin,
    async yurut(c) {
      const ai = c.ai;
      jsonYanit(c.yanit, 200, {
        liste: (await baglantilar(c.db)).map(gorunen), uyelikSahibi: uyelikSahibi(), sahibi: sahibiMi(c.kimlik!.kullaniciAdi),
        dosyadaki: ai ? { model: ai.model, anahtar: !ai.yalnizUyelik, uyelik: ai.uyelik !== undefined } : null,
      });
    },
  },
  { yontem: "POST", desen: "/api/ai/baglantilar", izin, yurut: (c) => kaydet(c, null) },
  { yontem: "PUT", desen: "/api/ai/baglantilar/:id", izin, yurut: (c) => kaydet(c, sayiParam(c.params.id)) },
  {
    yontem: "DELETE", desen: "/api/ai/baglantilar/:id", izin,
    async yurut(c) {
      const b = await bul(c, sayiParam(c.params.id));
      await islem(c.db, async (q) => {
        await q.query("DELETE FROM ai_baglanti WHERE id = $1", [b.id]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_baglanti", kayitId: b.id, islem: "SİL", eski: gorunen(b), ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    // Kaydetmeden önce servisteki modelleri listeler.
    yontem: "POST", desen: "/api/ai/modeller", izin,
    async yurut(c) {
      const g = await oku(c, servisSema.extend({ id: z.number().int().positive().nullish() })), eski = g.id ? await bul(c, g.id) : null;
      jsonYanit(c.yanit, 200, { modeller: await servisten(async () => {
        const { adres, anahtar } = servis(g, eski);
        return g.tur === "claude" ? claudeModelleri(anahtar!) : openaiModelleri({ anahtar: anahtar ?? undefined, adres: adres ?? undefined, yerel: g.tur === "yerel" });
      }) });
    },
  },
  { yontem: "POST", desen: "/api/ai/baglantilar/:id/dene", izin, yurut: dene },
  {
    yontem: "GET", desen: "/api/ai/chatgpt", izin,
    async yurut(c) { sahip(c); jsonYanit(c.yanit, 200, { ...await servisten(() => c.chatgpt.durum()), hata: c.chatgpt.sonGirisHatasi }); },
  },
  {
    yontem: "POST", desen: "/api/ai/chatgpt", izin,
    async yurut(c) {
      sahip(c);
      const d = await servisten(() => c.chatgpt.girisBaslat());
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_baglanti", olay: "CHATGPT_GIRIS", ip: c.ip });
      jsonYanit(c.yanit, 200, d);
    },
  },
  {
    yontem: "DELETE", desen: "/api/ai/chatgpt", izin,
    async yurut(c) {
      sahip(c);
      await servisten(() => c.chatgpt.cikis());
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_baglanti", olay: "CHATGPT_CIKIS", ip: c.ip });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
];
