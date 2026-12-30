/**
 * AI > Agentlar, Skill'ler, Araçlar ekranlarının uçları (`ai.yonet`; model çalıştıranlar ayrıca `ai.kullan`).
 * Her kayıt önceki hâliyle birlikte denetim izine ve `ai_surum`a yazılır. Yazılar TC ve IBAN'dan arındırılıp saklanır.
 * Agentı son kaydeden, onun sahibi olur: agent kendi başına çalışırken o kişinin yetkisini kullanır.
 */
import { metinSuz, skillCoz } from "@bordro/ai";
import { metindekiAraclar, SERBESTLIKLER, secimDegistir, type AiCalismasi, type AiCalismaOzeti, type AiGelistirme, type AiSecimi, type AracTarifi } from "@bordro/db/ai-gelistirme";
import { DUGUMLER, KOSUL_OPLARI, varsayilanAyar, zamanSorunu } from "@bordro/db/akis";
import { islem, type Sorgulayici } from "@bordro/db-pg";
import { z } from "zod";
import { takvimSonraki } from "../ai/agent-motoru.js";
import { aracDene, butunAraclar, girdiOzeti, programAdi, taslakGirdileri, tarifSorunu } from "../ai/arac-kumesi.js";
import { bicimliCalistir, modelSec } from "../ai/calistir.js";
import { agentBul, agentlar, asistan, kapalilar, programSkilleri, skillHavuzu, type AgentKaydi } from "../ai/hedef.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const izin = "ai.yonet";
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const yazi = (enCok: number, ad: string) => z.string().max(enCok, `${ad} çok uzun`).transform((s) => metinSuz(s.replace(/\r\n/g, "\n")));
const dolu = (enCok: number, ad: string) => z.string().trim().min(1, `${ad} yazın`).max(enCok, `${ad} çok uzun`).transform((s) => metinSuz(s.replace(/\r\n/g, "\n")));
const nesne = z.record(z.string().max(60), z.unknown());
const kosullar = z.object({ bagla: z.enum(["ve", "veya"]), satirlar: z.array(z.object({ alan: z.string().max(60), op: z.enum(KOSUL_OPLARI), deger: z.string().max(500).default("") })).max(20) });
const girdi = z.object({ ad: z.string().max(40), etiket: z.string().max(200), tip: z.enum(["sayi", "para", "metin", "tarih", "evet"]), zorunlu: z.boolean().optional() });

const skillSema = z.object({
  ad: z.string().regex(/^[a-z0-9-]{2,60}$/, "Kısa ad küçük İngilizce harf, rakam ve tireden oluşur"), baslik: dolu(80, "Ad"), aciklama: dolu(1000, "Ne zaman kullanılacağını"),
  komut: z.string().trim().nullish().transform((s) => s?.replace(/^\//, "") || null).pipe(z.string().regex(/^[a-z]{2,20}$/, "Komut 2-20 küçük İngilizce harf olur").nullable()), metin: dolu(60_000, "Yöntemi"),
});
const tarifSema: z.ZodType<AracTarifi> = z.discriminatedUnion("tur", [
  z.object({ tur: z.literal("veri"), kaynak: z.string().max(40), ayar: nesne, aiDoldurur: z.array(z.string().max(40)).max(20), girdiler: z.array(girdi).max(15), kosullar: kosullar.nullable(), sirala: z.object({ alan: z.string().max(60), yon: z.enum(["artan", "azalan"]) }).nullable(), enCok: z.number().int().min(1).max(1000), alanlar: z.array(z.string().max(60)).max(60) }),
  z.object({ tur: z.literal("hazir"), arac: z.string().max(60), sabit: nesne }),
  z.object({ tur: z.literal("akis"), akisId: z.number().int().positive("Akış seçin") }),
]);
const aracSema = z.object({ ad: z.string().regex(/^[a-z][a-z0-9_]{2,49}$/, "Kısa ad küçük İngilizce harf, rakam ve alt çizgiden oluşur"), etiket: dolu(80, "Ad"), aciklama: dolu(2000, "Ne işe yaradığını"), tanim: tarifSema });
const secim = z.object({ yeni: z.boolean(), liste: z.array(z.string().max(60)).max(1000).transform((l) => [...new Set(l)].sort()) });
const agentSema = z.object({
  ad: dolu(80, "Agentın adını"), aciklama: yazi(1000, "Açıklama"), yonerge: yazi(40_000, "İş tanımı"), araclar: secim, skiller: secim, model: z.string().max(300).nullable(), bicim: z.enum(["hizli", "ajan"]),
  serbestlik: z.enum(["sor", "yap", "hazirla"]), enCokAdim: z.number().int().min(3, "En az 3 adım").max(80, "En çok 80 adım"), herkes: z.boolean(), takvim: nesne.nullable(), gorev: yazi(20_000, "Görev"), acik: z.boolean(),
});

async function oku<T>(c: Ctx, sema: z.ZodType<T>): Promise<T> {
  const r = sema.safeParse(await c.govde());
  if (!r.success) throw hata422(r.error.issues[0]?.message ?? "Bilgiler eksik");
  return r.data;
}
const kullanir = (c: Ctx): void => { if (!izinVar(c.kimlik!, "ai.kullan")) throw new HttpHatasi(403, "izin-yok", "Yapay zekâ çalıştırmak için izniniz yok (ai.kullan)"); };
type Tur = "skill" | "arac" | "agent";
const TABLO = { skill: "ai_skill", arac: "ai_arac", agent: "ai_agent" } as const;
/** Yeni sürümü ve denetim kaydını yazar. */
async function iz(q: Sorgulayici, c: Ctx, tur: Tur, id: number, no: number, eski: unknown, yeni: object): Promise<void> {
  await q.query("INSERT INTO ai_surum (tur, kayit_id, no, icerik, yazan) VALUES ($1,$2,$3,$4,$5)", [tur, id, no, JSON.stringify(yeni), c.kimlik!.adSoyad]);
  await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: TABLO[tur], kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ?? undefined, yeni, ip: c.ip });
}
/** Aynı ad, komut ya da agent adı ikinci kez yazılırsa anlaşılır ileti. */
async function tekil<T>(is: () => Promise<T>, m: string): Promise<T> {
  try { return await is(); } catch (e) { if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "ayni-ad", m); throw e; }
}
/** Silinen aracın ve skill'in adı seçimlerde ve kapalı listesinde kalmaz. */
async function adiTemizle(q: Sorgulayici, tur: "arac" | "skill", ad: string): Promise<void> {
  const kolon = tur === "arac" ? "araclar" : "skiller";
  await q.query(`UPDATE ai_agent SET ${kolon} = jsonb_set(${kolon}, '{liste}', (${kolon}->'liste') - $1::text) WHERE ${kolon}->'liste' ? $1::text`, [ad]);
  await q.query("DELETE FROM ai_kapali WHERE tur = $1 AND ad = $2", [tur, ad]);
}

// ---------- Liste ----------
async function hepsi(c: Ctx): Promise<AiGelistirme> {
  const [araclar, skiller, l, kapali, kullanim] = await Promise.all([
    butunAraclar(c.db), skillHavuzu(c.db), agentlar(c.db, c.kimlik!.kullaniciId), kapalilar(c.db, "arac"),
    c.db.query<{ ad: string; n: number }>("SELECT x AS ad, count(*)::int AS n FROM ai_kayit, unnest(araclar) x WHERE zaman > now() - interval '30 days' GROUP BY 1").then((r) => new Map(r.rows.map((x) => [x.ad, x.n]))),
  ]);
  const gorunen = araclar.filter((x) => x.arac.ad !== "skill_oku"), adlar = gorunen.map((x) => x.arac.ad);
  return {
    araclar: gorunen.map(({ arac: a, kendi, sorun }) => ({ ad: a.ad, etiket: a.etiket, modul: a.modul, aciklama: kendi?.aciklama ?? a.aciklama, sayfa: a.sayfa, kaynak: a.kaynak, ...(a.dis ? { dis: true } : {}), yazan: a.yazan, kapali: kapali.has(a.ad), girdiler: girdiOzeti(a.girdi), kullanim: kullanim.get(a.ad) ?? 0, ...(kendi ? { id: kendi.id, tanim: kendi.tanim, surum: kendi.surum } : {}), ...(sorun ? { sorun } : {}) })),
    skiller: skiller.map((s) => ({ ad: s.ad, baslik: s.baslik, aciklama: s.aciklama, komut: s.komut, metin: s.metin, kaynak: s.kaynak, kapali: s.kapali, araclar: metindekiAraclar(s.metin, adlar), ...(s.id ? { id: s.id, surum: s.surum } : {}) })),
    agentlar: l,
  };
}

// ---------- Skill ----------
async function skillKaydet(c: Ctx, id: number | null): Promise<void> {
  const g = await oku(c, skillSema);
  const eski = id === null ? null : (await c.db.query<{ ad: string; baslik: string; aciklama: string; komut: string | null; metin: string }>("SELECT ad, baslik, aciklama, komut, metin FROM ai_skill WHERE id = $1", [id])).rows[0];
  if (id !== null && !eski) throw new HttpHatasi(404, "bulunamadi", "Skill bulunamadı");
  if (eski && eski.ad !== g.ad) throw hata422("Skill'in kısa adı sonradan değişmez");
  if (g.komut && programSkilleri().some((s) => s.komut === g.komut && s.ad !== g.ad)) throw new HttpHatasi(409, "ayni-ad", `/${g.komut} komutunu başka bir skill kullanıyor`);
  const no = await tekil(() => islem(c.db, async (q) => {
    const alanlar = [g.baslik, g.aciklama, g.komut, g.metin];
    const r = (id === null ? await q.query<{ id: string; surum: number }>("INSERT INTO ai_skill (baslik, aciklama, komut, metin, ad) VALUES ($1,$2,$3,$4,$5) RETURNING id, surum", [...alanlar, g.ad])
      : await q.query<{ id: string; surum: number }>("UPDATE ai_skill SET baslik=$1, aciklama=$2, komut=$3, metin=$4, surum=surum+1, guncelleme=now() WHERE id=$5 RETURNING id, surum", [...alanlar, id])).rows[0]!;
    await iz(q, c, "skill", Number(r.id), r.surum, eski, g);
    return Number(r.id);
  }), "Bu kısa ad ya da komut başka bir skill'de var");
  jsonYanit(c.yanit, id === null ? 201 : 200, { id: no });
}

// ---------- Araç ----------
async function aracKaydet(c: Ctx, id: number | null): Promise<void> {
  const g = await oku(c, aracSema);
  if (programAdi(g.ad)) throw new HttpHatasi(409, "ayni-ad", "Bu kısa ad programın hazır bir aracında var; başka ad verin");
  const eski = id === null ? null : (await c.db.query<{ ad: string; etiket: string; aciklama: string; tanim: AracTarifi }>("SELECT ad, etiket, aciklama, tanim FROM ai_arac WHERE id = $1", [id])).rows[0];
  if (id !== null && !eski) throw new HttpHatasi(404, "bulunamadi", "Araç bulunamadı");
  if (eski && eski.ad !== g.ad) throw hata422("Aracın kısa adı sonradan değişmez");
  const sorun = await tarifSorunu(c.db, g.tanim);
  if (sorun) throw hata422(sorun);
  const no = await tekil(() => islem(c.db, async (q) => {
    const alanlar = [g.etiket, g.aciklama, JSON.stringify(g.tanim)];
    const r = (id === null ? await q.query<{ id: string; surum: number }>("INSERT INTO ai_arac (etiket, aciklama, tanim, ad) VALUES ($1,$2,$3,$4) RETURNING id, surum", [...alanlar, g.ad])
      : await q.query<{ id: string; surum: number }>("UPDATE ai_arac SET etiket=$1, aciklama=$2, tanim=$3, surum=surum+1, guncelleme=now() WHERE id=$4 RETURNING id, surum", [...alanlar, id])).rows[0]!;
    await iz(q, c, "arac", Number(r.id), r.surum, eski, g);
    return Number(r.id);
  }), "Bu kısa ad başka bir araçta var");
  jsonYanit(c.yanit, id === null ? 201 : 200, { id: no });
}

async function kayitSil(c: Ctx, tur: "skill" | "arac"): Promise<void> {
  const id = sayiParam(c.params.id);
  await islem(c.db, async (q) => {
    const r = (await q.query<{ ad: string }>(`DELETE FROM ${TABLO[tur]} WHERE id = $1 RETURNING *`, [id])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı");
    await q.query("DELETE FROM ai_surum WHERE tur = $1 AND kayit_id = $2", [tur, id]);
    // Programdaki skill'in kopyası silinince programdaki geri gelir; seçimi ve açık/kapalı hâli korunur.
    if (tur === "arac" || !programSkilleri().some((s) => s.ad === r.ad)) await adiTemizle(q, tur, r.ad);
    await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: TABLO[tur], kayitId: id, islem: "SİL", eski: r, ip: c.ip });
  });
  jsonYanit(c.yanit, 200, { tamam: true });
}

// ---------- Agent ----------
type AgentGirdisi = z.infer<typeof agentSema>;
function agentDenetle(g: AgentGirdisi): Date | null {
  if (!g.yonerge.trim()) throw hata422("Agentın ne yapacağını yazın");
  if (!g.takvim) { if (g.acik) throw hata422("Zamanlı çalışma için zamanı seçin"); return null; }
  const z = zamanSorunu({ ...varsayilanAyar("zaman"), ...g.takvim });
  if (z) throw hata422(z);
  if (!g.acik) return null;
  if (!g.gorev.trim()) throw hata422("Zamanı gelince ne yapacağını yazın");
  return takvimSonraki(g.takvim, new Date());
}
async function agentKaydet(c: Ctx, id: number | null): Promise<void> {
  const g = await oku(c, agentSema), eski = id === null ? null : await agentBul(c.db, id), k = c.kimlik!;
  if (eski?.asistan) Object.assign(g, { ad: eski.ad, aciklama: eski.aciklama, model: null, bicim: "hizli", serbestlik: "sor", herkes: false, takvim: null, gorev: "", acik: false });
  const sonraki = eski?.asistan ? null : agentDenetle(g);
  if (g.acik && !izinVar(k, "ai.kullan")) kullanir(c);
  const no = await tekil(() => islem(c.db, async (q) => {
    const alanlar = [g.ad, g.aciklama, g.yonerge, JSON.stringify(g.araclar), JSON.stringify(g.skiller), g.model, g.bicim, g.serbestlik, g.enCokAdim, g.herkes, g.takvim === null ? null : JSON.stringify(g.takvim), g.gorev, g.acik, sonraki, eski?.asistan ? null : k.kullaniciId];
    const r = (id === null
      ? await q.query<{ id: string; surum: number }>("INSERT INTO ai_agent (ad, aciklama, yonerge, araclar, skiller, model, bicim, serbestlik, en_cok_adim, herkes, takvim, gorev, acik, sonraki, sahip_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id, surum", alanlar)
      : await q.query<{ id: string; surum: number }>("UPDATE ai_agent SET ad=$1, aciklama=$2, yonerge=$3, araclar=$4, skiller=$5, model=$6, bicim=$7, serbestlik=$8, en_cok_adim=$9, herkes=$10, takvim=$11, gorev=$12, acik=$13, sonraki=$14, sahip_id=$15, surum=surum+1, guncelleme=now() WHERE id=$16 RETURNING id, surum", [...alanlar, id])).rows[0]!;
    await iz(q, c, "agent", Number(r.id), r.surum, eski, g);
    return Number(r.id);
  }), "Bu adda başka bir agent var");
  jsonYanit(c.yanit, id === null ? 201 : 200, { id: no });
}
/** Taslak ekrandan gelir; kaydedilmesi gerekmez. */
const taslakAgent = (g: AgentGirdisi): AgentKaydi => ({ id: null, asistan: false, ad: g.ad, aciklama: g.aciklama, yonerge: g.yonerge, araclar: g.araclar, skiller: g.skiller, model: g.model, bicim: g.bicim, serbestlik: g.serbestlik, enCokAdim: g.enCokAdim });

// ---------- Çalışmalar ----------
interface CalismaSatiri { id: string; agent_id: string | null; agent_adi: string; baslatan: AiCalismaOzeti["baslatan"]; durum: AiCalismaOzeti["durum"]; gorev: string; model: string | null; hata: string | null; baslangic: Date; bitis: Date | null; is_sayisi: number; sonuc: string | null; adimlar: AiCalismasi["adimlar"]; isler: AiCalismasi["isler"]; girdi: number; cikti: number }
const ozet = (r: CalismaSatiri): AiCalismaOzeti => ({ id: Number(r.id), agentId: r.agent_id === null ? null : Number(r.agent_id), agentAdi: r.agent_adi, baslatan: r.baslatan, durum: r.durum, gorev: r.gorev, model: r.model, hata: r.hata, baslangic: r.baslangic.toISOString(), bitis: r.bitis?.toISOString() ?? null, isSayisi: r.is_sayisi });
async function calismaBul(c: Ctx, id: number): Promise<CalismaSatiri> {
  const r = (await c.db.query<CalismaSatiri>("SELECT *, jsonb_array_length(isler) AS is_sayisi FROM ai_calisma WHERE id = $1 AND sahip_id = $2", [id, c.kimlik!.kullaniciId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
  return r;
}

// ---------- Yazıyla kur ----------
const TASLAK_SURESI = 4 * 60_000;
const taslakIstegi = z.object({ tur: z.enum(["skill", "arac", "agent"]), istek: dolu(8000, "Ne istediğinizi"), model: z.string().max(300).nullish(), mevcut: nesne.nullish() });
const TASLAK = {
  skill: z.object({
    baslik: z.string().max(80).describe("Ekranda görünen kısa ad"), aciklama: z.string().max(1000).describe("Ne zaman kullanılacağı; model skill'i buna bakarak seçer. Kullanıcının kurabileceği cümlelerden örnek ver"),
    komut: z.string().max(20).optional().describe("İsteğe bağlı /komut: yalnız küçük İngilizce harf"), metin: z.string().max(60_000).describe("Markdown yöntem: amaç, sırayla adımlar (hangi araç, hangi girdiyle), dikkat edilecekler, yanıtın biçimi"),
  }),
  agent: z.object({
    ad: z.string().max(80), aciklama: z.string().max(1000).describe("Bir cümle"), yonerge: z.string().max(40_000).describe("Agentın iş tanımı: amacı, adımları, neye dikkat edeceği, sonucu nasıl yazacağı"), gorev: z.string().max(4000).describe("Her çalışmada verilecek kısa görev cümlesi"),
    araclar: z.array(z.string()).describe("Gereken araçların adları; yalnız gerekenler"), skiller: z.array(z.string()).describe("İşe yarayan skill adları; yoksa boş"), serbestlik: z.enum(["sor", "yap", "hazirla"]).describe(SERBESTLIKLER.map((s) => `${s.kod}: ${s.aciklama}`).join(" · ")),
    takvim: z.object({ siklik: z.enum(["gunluk", "haftalik", "aylik"]), saat: z.string().describe("SS:DD"), gunler: z.array(z.number().int().min(1).max(7)).optional().describe("haftalik için; 1 pazartesi"), ayGunu: z.string().optional().describe("aylik için: 1-31 ya da son") }).nullish().describe("Yalnız düzenli çalışması isteniyorsa"),
  }),
  arac: z.object({
    etiket: z.string().max(80).describe("Ekrandaki kısa ad"), aciklama: z.string().max(2000).describe("Aracın ne döndürdüğü ve ne zaman kullanılacağı; model aracı buna bakarak seçer"), kaynak: z.string().describe("Kaynağın kodu"),
    ayar: z.record(z.string(), z.unknown()).describe("Sabit kalacak ayarlar"), aiDoldurur: z.array(z.string()).describe("Değerini her soruda yapay zekânın vereceği ayarlar (çoğunlukla firma ve donem)"),
    girdiler: z.array(girdi).describe("Koşullarda {ad} diye kullanılacak ek sorular; gerekmiyorsa boş. ad İngilizce harf ve alt çizgi"), kosullar: kosullar.nullish(), sirala: z.object({ alan: z.string(), yon: z.enum(["artan", "azalan"]) }).nullish(),
    enCok: z.number().int().min(1).max(1000).describe("En çok satır; çoğunlukla 200"), alanlar: z.array(z.string()).describe("Gösterilecek alan adları; boşsa hepsi"),
  }),
} as const;
async function taslakYaz(c: Ctx): Promise<void> {
  kullanir(c);
  const g = await oku(c, taslakIstegi), iptal = new AbortController(), saat = setTimeout(() => iptal.abort(), TASLAK_SURESI);
  c.yanit.once("close", () => { if (!c.yanit.writableFinished) iptal.abort(); });
  const araclar = (await butunAraclar(c.db)).filter((x) => !x.sorun && x.arac.ad !== "skill_oku").map((x) => x.arac), liste = araclar.map((a) => `- ${a.ad} (${a.modul}, ${a.etiket}${a.yazan ? ", yazar" : ""}): ${a.aciklama.slice(0, 260)}`).join("\n");
  const bilgi = g.tur === "arac"
    ? `Araç, aşağıdaki veri kaynaklarından birinin süzülmüş hâlidir. Kaynaklar:\n${DUGUMLER.filter((d) => d.grup === "veri" && d.kod !== "sorgu").map((d) => `- ${d.kod}: ${d.ad}. ${d.aciklama}. Ayarlar: ${d.ayarlar.map((x) => `${x.ad} (${x.etiket}${x.secenekler ? `: ${x.secenekler.map((s) => s.kod || "boş").join("|")}` : ""})`).join(", ") || "yok"}. Alanlar: ${(d.alanlar ?? []).map((x) => `${x.ad} (${x.etiket})`).join(", ") || "çalışınca belli olur"}`).join("\n")}\nKoşul işlemleri: ${KOSUL_OPLARI.join(", ")}. Tutar alanları TL'dir.`
    : `Programdaki araçlar:\n${liste}${g.tur === "agent" ? `\n\nSkill'ler:\n${(await skillHavuzu(c.db)).map((s) => `- ${s.ad}: ${s.aciklama}`).join("\n")}` : ""}`;
  const NE = { skill: "bir skill (yapay zekâya belli bir işin nasıl yapılacağını anlatan yöntem yazısı)", arac: "bir araç (yapay zekânın çağırıp veri okuduğu hazır sorgu)", agent: "bir agent (belli bir işi kendi başına yapan yardımcı)" }[g.tur];
  try {
    if ((await modelSec(c, g.model ?? null)).hafif) throw new HttpHatasi(422, "model-kucuk", "Sunucudaki küçük model bunu hazırlayamaz. Üstteki listeden başka bir model seçin ya da alanları elle doldurun.");
    const s = await bicimliCalistir<Record<string, unknown>>({
      c, model: g.model ?? null, sinyal: iptal.signal, enCokAdim: 3,
      sistem: `TT Persis, ayakkabı perakende grubunun insan kaynakları ve bordro programıdır. Kullanıcının anlattığına göre ${NE} hazırlarsın. Türkçe, kısa ve sade yaz. Bordro, vergi ve SGK hesabını modele yaptırma; rakamlar yalnız araçlardan gelir. Kullanıcının söylemediği bir kuralı uydurma.\n\n${bilgi}`,
      ileti: `${g.mevcut ? `Şu anki hâli:\n${JSON.stringify(g.mevcut)}\n\nİstenen değişiklik (söylenmeyen yerler aynı kalsın):\n` : ""}${g.istek}`,
    }, TASLAK[g.tur] as never);
    const d = s.deger;
    if (g.tur === "agent") {
      const var_ = (l: unknown, adlar: string[]) => (l as string[]).filter((x) => adlar.includes(x)).sort(), skiller = (await skillHavuzu(c.db)).map((x) => x.ad);
      d.araclar = { yeni: false, liste: var_(d.araclar, araclar.map((a) => a.ad)) } satisfies AiSecimi; d.skiller = { yeni: false, liste: var_(d.skiller, skiller) } satisfies AiSecimi;
      d.takvim ??= null;
    }
    if (g.tur === "arac") {
      const { etiket, aciklama, ...t } = d as z.infer<(typeof TASLAK)["arac"]>, tanim: AracTarifi = { tur: "veri", ...t, kosullar: (t.kosullar?.satirlar.length ? t.kosullar : null) as never, sirala: t.sirala ?? null };
      return jsonYanit(c.yanit, 200, { taslak: { etiket, aciklama, tanim }, sorun: await tarifSorunu(c.db, tanim) });
    }
    jsonYanit(c.yanit, 200, { taslak: d, sorun: null });
  } catch (e) {
    if (iptal.signal.aborted && !c.yanit.destroyed) throw new HttpHatasi(422, "ai-yavas", "Model dört dakikada yanıt vermedi");
    throw e;
  } finally { clearTimeout(saat); }
}

const rota = (yontem: Rota["yontem"], desen: string, yurut: Rota["yurut"]): Rota => ({ yontem, desen, izin, yurut });
const denemeSema = z.object({ gorev: dolu(20_000, "Görevi") });
export const aiGelistirmeRotalari: Rota[] = [
  rota("GET", "/api/ai/gelistirme", async (c) => jsonYanit(c.yanit, 200, await hepsi(c))),
  rota("POST", "/api/ai/taslak", taslakYaz),
  rota("GET", "/api/ai/surumler/:tur/:id", async (c) => {
    const r = await c.db.query("SELECT no, yazan, zaman, icerik FROM ai_surum WHERE tur = $1 AND kayit_id = $2 ORDER BY no DESC LIMIT 50", [c.params.tur, sayiParam(c.params.id)]);
    jsonYanit(c.yanit, 200, { liste: r.rows });
  }),
  // Herkese kapat / aç
  rota("POST", "/api/ai/kapali", async (c) => {
    const g = await oku(c, z.object({ tur: z.enum(["arac", "skill"]), adlar: z.array(z.string().max(60)).min(1).max(500), kapali: z.boolean() }));
    const bilinen = new Set(g.tur === "arac" ? (await butunAraclar(c.db)).map((x) => x.arac.ad).filter((x) => x !== "skill_oku") : (await skillHavuzu(c.db)).map((x) => x.ad));
    if (g.adlar.some((x) => !bilinen.has(x))) throw hata422("Listede olmayan bir ad var; sayfayı yenileyin");
    await islem(c.db, async (q) => {
      if (g.kapali) await q.query("INSERT INTO ai_kapali (tur, ad) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [g.tur, g.adlar]);
      else await q.query("DELETE FROM ai_kapali WHERE tur = $1 AND ad = ANY($2)", [g.tur, g.adlar]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_kapali", islem: "GÜNCELLE", olay: g.kapali ? "AI_KAPATILDI" : "AI_ACILDI", yeni: { tur: g.tur, adlar: g.adlar }, ip: c.ip });
    });
    jsonYanit(c.yanit, 200, { tamam: true });
  }),
  // Bir hedefe (asistan ya da agent) araç ya da skill verir, geri alır
  rota("POST", "/api/ai/dagitim", async (c) => {
    const g = await oku(c, z.object({ agentId: z.number().int().positive(), tur: z.enum(["arac", "skill"]), adlar: z.array(z.string().max(60)).min(1).max(500), acik: z.boolean() })), kolon = g.tur === "arac" ? "araclar" : "skiller";
    await islem(c.db, async (q) => {
      const r = (await q.query<{ secim: AiSecimi; asistan: boolean }>(`SELECT ${kolon} AS secim, asistan FROM ai_agent WHERE id = $1 FOR UPDATE`, [g.agentId])).rows[0];
      if (!r) throw new HttpHatasi(404, "bulunamadi", "Agent bulunamadı");
      const yeni = secimDegistir(r.secim, g.adlar, g.acik);
      await q.query(`UPDATE ai_agent SET ${kolon} = $2, sahip_id = $3, guncelleme = now() WHERE id = $1`, [g.agentId, JSON.stringify(yeni), r.asistan ? null : c.kimlik!.kullaniciId]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_agent", kayitId: g.agentId, islem: "GÜNCELLE", olay: "AI_DAGITIM", eski: { [kolon]: r.secim }, yeni: { [kolon]: yeni }, ip: c.ip });
    });
    jsonYanit(c.yanit, 200, { tamam: true });
  }),

  rota("POST", "/api/ai/skiller", (c) => skillKaydet(c, null)),
  rota("PUT", "/api/ai/skiller/:id", (c) => skillKaydet(c, sayiParam(c.params.id))),
  rota("DELETE", "/api/ai/skiller/:id", (c) => kayitSil(c, "skill")),
  // SKILL.md dosyasını alanlara ayırır; kaydetmez
  rota("POST", "/api/ai/skiller/oku", async (c) => {
    const { dosya } = await oku(c, z.object({ dosya: z.string().min(1).max(200_000) }));
    try { jsonYanit(c.yanit, 200, skillCoz(dosya)); } catch (e) { throw hata422((e as Error).message); }
  }),
  // Skill'i kaydetmeden, asistanın araçlarıyla bir soruda dener
  rota("POST", "/api/ai/skiller/dene", async (c) => {
    kullanir(c);
    const g = await oku(c, denemeSema.extend({ baslik: z.string().max(80), metin: dolu(60_000, "Yöntemi"), model: z.string().max(300).nullable() })), a = await asistan(c.db), k = c.kimlik!;
    const agent: AgentKaydi = { ...a, id: null, asistan: false, ad: g.baslik.trim() || "Skill denemesi", yonerge: `Kullanıcının isteğini şu yöntemle yap:\n\n${g.metin}`, skiller: { yeni: false, liste: [] }, model: g.model, serbestlik: "hazirla", enCokAdim: 25 };
    jsonYanit(c.yanit, 202, { calismaId: await c.otomasyon.agentlar.baslat({ agent, sahipId: k.kullaniciId, baslatan: "deneme", gorev: g.gorev, bildir: null }) });
  }),

  rota("POST", "/api/ai/araclar", (c) => aracKaydet(c, null)),
  rota("PUT", "/api/ai/araclar/:id", (c) => aracKaydet(c, sayiParam(c.params.id))),
  rota("DELETE", "/api/ai/araclar/:id", (c) => kayitSil(c, "arac")),
  rota("POST", "/api/ai/araclar/denetle", async (c) => jsonYanit(c.yanit, 200, await taslakGirdileri(c.db, { ad: "deneme", etiket: "", aciklama: "", tanim: (await oku(c, z.object({ tanim: tarifSema }))).tanim }))),
  // Aracı modele sormadan, deneyenin yetkisiyle bir kez çalıştırır; sonuç yapay zekânın göreceği hâliyle döner
  rota("POST", "/api/ai/araclar/dene", async (c) => {
    const g = await oku(c, z.object({ ad: z.string().max(60).optional(), tanim: tarifSema.optional(), girdi: nesne }));
    jsonYanit(c.yanit, 200, await aracDene(c, g.tanim ? { taslak: { ad: "deneme", etiket: "", aciklama: "", tanim: g.tanim } } : { ad: g.ad ?? "" }, g.girdi, await skillHavuzu(c.db)));
  }),

  rota("POST", "/api/ai/agentlar", (c) => agentKaydet(c, null)),
  rota("PUT", "/api/ai/agentlar/:id", (c) => agentKaydet(c, sayiParam(c.params.id))),
  rota("DELETE", "/api/ai/agentlar/:id", async (c) => {
    const a = await agentBul(c.db, sayiParam(c.params.id));
    if (a.asistan) throw hata422("Asistan silinemez");
    await islem(c.db, async (q) => {
      await q.query("DELETE FROM ai_agent WHERE id = $1", [a.id]);
      await q.query("DELETE FROM ai_surum WHERE tur = 'agent' AND kayit_id = $1", [a.id]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_agent", kayitId: a.id, islem: "SİL", eski: a, ip: c.ip });
    });
    jsonYanit(c.yanit, 200, { tamam: true });
  }),
  rota("POST", "/api/ai/agentlar/dene", async (c) => {
    kullanir(c);
    const g = await oku(c, denemeSema.extend({ agent: agentSema }));
    jsonYanit(c.yanit, 202, { calismaId: await c.otomasyon.agentlar.baslat({ agent: taslakAgent(g.agent), sahipId: c.kimlik!.kullaniciId, baslatan: "deneme", gorev: g.gorev, bildir: null }) });
  }),
  rota("POST", "/api/ai/agentlar/:id/calistir", async (c) => {
    kullanir(c);
    const g = await oku(c, denemeSema), a = await agentBul(c.db, sayiParam(c.params.id));
    if (a.asistan) throw hata422("Asistan sağ panelden kullanılır");
    const calismaId = await c.otomasyon.agentlar.baslat({ agent: a, sahipId: c.kimlik!.kullaniciId, baslatan: "elle", gorev: g.gorev, bildir: null });
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_agent", kayitId: a.id, islem: "GÜNCELLE", olay: "AGENT_CALISTIR", yeni: { calismaId }, ip: c.ip });
    jsonYanit(c.yanit, 202, { calismaId });
  }),

  // Çalışmanın içeriği ücret taşıyabilir: herkes yalnız kendi yetkisiyle yürüyenleri görür.
  rota("GET", "/api/ai/calismalar", async (c) => {
    const agentId = Number(c.sorgu.get("agent")) || null;
    const r = await c.db.query<CalismaSatiri>("SELECT id, agent_id, agent_adi, baslatan, durum, gorev, model, hata, baslangic, bitis, jsonb_array_length(isler) AS is_sayisi FROM ai_calisma WHERE sahip_id = $1 AND ($2::bigint IS NULL OR agent_id = $2) ORDER BY id DESC LIMIT 100", [c.kimlik!.kullaniciId, agentId]);
    jsonYanit(c.yanit, 200, { liste: r.rows.map(ozet) });
  }),
  rota("GET", "/api/ai/calismalar/:id", async (c) => {
    const r = await calismaBul(c, sayiParam(c.params.id));
    jsonYanit(c.yanit, 200, { ...ozet(r), sonuc: r.sonuc, adimlar: r.adimlar, isler: r.isler, girdi: r.girdi, cikti: r.cikti } satisfies AiCalismasi);
  }),
  rota("POST", "/api/ai/calismalar/:id/durdur", async (c) => {
    const r = await calismaBul(c, sayiParam(c.params.id));
    await c.otomasyon.agentlar.kes(Number(r.id));
    jsonYanit(c.yanit, 200, { tamam: true });
  }),
];
