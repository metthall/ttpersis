/**
 * Yapay zekâ asistanı: sohbet uçları. Model bağlantısı `packages/ai`, araçlar `ai/araclar.ts`, kime hangisi açık `ai/arac-kumesi.ts`.
 * Model her soruda kullanıcının seçtiğidir (ai/modeller.ts). İki çalışma biçimi vardır: "hizli" (turCalistir) ve "ajan" (uzun işler için
 * Claude Agent, üyelikle ChatGPT); araçlar, yetki ve süzgeç ortaktır.
 * Kullanıcının yazdığı ileti de TC ve IBAN'dan arındırılıp öyle saklanır ve gönderilir.
 * Yanıt satır satır JSON akar: {t:"sohbet"|"metin"|"arac"|"gorsel"|"altGorev"|"bitti"|"hata", ...}. İstemci bağlantıyı kapatırsa model isteği de kesilir.
 */
import { dusunceleriAt, metinSuz, SaglayiciHatasi, turCalistir, type AracCagrisi, type Ajan, type Blok, type Kullanim, type Mesaj } from "@bordro/ai";
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import { butunAraclar, hedefKumesi, kumeYap, type AracKumesi } from "../ai/arac-kumesi.js";
import { istanbulGunu, type Gorsel } from "../ai/araclar.js";
import { aiCiktiIndir } from "../ai/cikti.js";
import { DOSYA_SINIRI, EN_COK_DOSYA, dosyaAl, dosyaBeklet } from "../ai/dosya.js";
import { gorselRaporIndir } from "../ai/gorsel-rapor.js";
import { EN_COK_GORUNTU, GORUNTU_SINIRI, goruntuAl, goruntuBeklet, goruntuBirak, goruntuSuz } from "../ai/goruntu.js";
import { HAFIF_ADIM, hafifGecmis, hafifKume, hafifSigar, hafifYonerge } from "../ai/hafif.js";
import { agentBul, agentKullanir, agentlar, asistan, hedefSkilleri, skillHavuzu, type SkillKaydi } from "../ai/hedef.js";
import { EN_COK_KISAYOL, kisayolAracOzeti, kisayolFirmaId, kisayolMetni, kisayolSema, kisayolSkillKomutu, sonDonemler } from "../ai/kisayol.js";
import { sablonKisayolOzeti } from "../ai/sablon.js";
import { kisininModelleri } from "../ai/modeller.js";
import { yonerge } from "../ai/yonerge.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { firmaSuzgeci, HttpHatasi } from "../kimlik.js";
import { govdeOku } from "./yukleme.js";
import { sorguSema } from "../rpc/model.js";
import type { Ctx, Rota } from "../sunucu.js";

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
  /** Seçilen model (durum yanıtındaki `modeller[].id`); yoksa ilk model */
  model: z.string().max(300).nullish(),
  bicim: z.enum(["hizli", "ajan"]).default("hizli"),
  /** Yeni sohbette konuşulacak agent; yoksa asistan. Süren sohbetin muhatabı değişmez. */
  agentId: z.number().int().positive().nullish(),
  sayfa: z.string().max(60).nullish(),
  firmaId: z.number().int().positive().nullish(),
  ekran: ekranSema.nullish().catch(null),
  goruntuler: z.array(z.uuid()).max(EN_COK_GORUNTU).default([]),
  dosyalar: z.array(z.uuid()).max(EN_COK_DOSYA).default([]),
  kisayollar: z.array(kisayolSema).max(EN_COK_KISAYOL).default([]),
});

async function sohbetSahibi(c: Ctx, id: number): Promise<{ id: number; baslik: string; agentId: number | null }> {
  const r = (await c.db.query<{ id: number; baslik: string; agentId: number | null }>("SELECT id, baslik, agent_id::int AS \"agentId\" FROM ai_sohbet WHERE id = $1 AND kullanici_id = $2", [id, c.kimlik!.kullaniciId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Sohbet bulunamadı");
  return { ...r, id: Number(r.id) };
}

/** Asistanın baktığı kaynaklar; aynı kaynak bir kez. */
const aracBilgisi = (kume: AracKumesi, bloklar: readonly Blok[]) => bloklar.filter((b) => b.type === "tool_use" && kume.bul(String(b.name))).map((b) => { const a = kume.bul(String(b.name))!; return { etiket: a.etiket, sayfa: a.sayfa }; });
/** Grafikler, görsel raporlar ve hazırlanan ekranlar; hata dönen çağrı gösterilmez. */
const gorselBilgisi = (kume: AracKumesi, bloklar: readonly Blok[], hatali: ReadonlySet<string>, sonuclar: ReadonlyMap<string, string>): Gorsel[] =>
  bloklar.filter((b) => b.type === "tool_use" && !hatali.has(String(b.id))).map((b) => kume.gorsel(String(b.name), b.input, sonuclar.get(String(b.id)))).filter((g) => g !== null);
const goruntuler = (bloklar: readonly Blok[]): Blok[] => bloklar.filter((b) => b.type === "image");
const gorunenMetin = (bloklar: readonly Blok[]): string => bloklar.filter((b) => b.type === "text").map((b) => String(b.text)).join("");

function komutSkilli(metin: string, skiller: readonly SkillKaydi[]): SkillKaydi | undefined {
  const komut = /^\/([a-z]+)(?=\s|$)/.exec(metin)?.[1];
  return komut ? skiller.find((s) => s.komut === komut) : undefined;
}

async function iletiMetni(c: Ctx, g: z.infer<typeof istekSema>, metin: string, skiller: readonly SkillKaydi[]): Promise<Blok[]> {
  const k = c.kimlik!;
  const kisayolFirma = kisayolFirmaId(g.kisayollar);
  if (kisayolFirma !== null) c.firmaKontrol(kisayolFirma);
  if (g.firmaId) c.firmaKontrol(g.firmaId);
  const etkinFirmaId = kisayolFirma ?? g.firmaId ?? null;
  const firma = etkinFirmaId ? (await c.db.query<{ kod: string; unvan: string }>("SELECT kod, unvan FROM firma WHERE id = $1", [etkinFirmaId])).rows[0] : null;
  const saat = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const ekDosyalar = g.dosyalar.map((id) => {
    const d = dosyaAl(k.kullaniciId, id);
    return { dosyaId: d.id, ad: d.ad, uzanti: d.uzanti, boyut: d.boyut };
  });
  const baglam = { bugun: istanbulGunu(), saat, kullanici: k.adSoyad, acikEkran: g.sayfa ?? "bilinmiyor", secilenFirma: firma ? { firmaId: etkinFirmaId, kod: firma.kod, unvan: firma.unvan } : "Tüm firmalar", ...(g.ekran ? { ekran: ekranOzeti(g.ekran) } : {}), ...(ekDosyalar.length ? { yuklenenDosyalar: ekDosyalar } : {}) };
  const skillKomut = kisayolSkillKomutu(g.kisayollar);
  const skill = komutSkilli(metin, skiller) ?? (skillKomut ? skiller.find((s) => s.komut === skillKomut) : undefined);
  const kisayolBlok = kisayolMetni(g.kisayollar);
  return [
    { type: "text", text: `<program>${metinSuz(JSON.stringify(baglam))}</program>` },
    ...(kisayolBlok ? [{ type: "text", text: kisayolBlok }] : []),
    ...(skill ? [{ type: "text", text: `<skill ad="${skill.ad}">\n${skill.metin}\n</skill>` }] : []),
    ...g.goruntuler.map((id): Blok => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: goruntuAl(k.kullaniciId, id) } })),
    { type: "text", text: metin },
  ];
}

async function sohbet(c: Ctx): Promise<void> {
  const r = istekSema.safeParse(await c.govde());
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "İleti boş ya da çok uzun");
  const g = r.data, k = c.kimlik!, modeller = await kisininModelleri(c, k.kullaniciAdi);
  if (!modeller.length) throw new HttpHatasi(503, "ai-kapali", "Asistan bu hesap için açık değil");
  const secilen = g.model ? modeller.find((m) => m.id === g.model) : modeller[0];
  if (!secilen) throw new HttpHatasi(422, "model-yok", "Seçtiğiniz model artık kullanılamıyor. Başka bir model seçin.");
  if (!secilen.hizli) g.bicim = "ajan";
  const ajan = g.bicim === "ajan" ? secilen.ajan : undefined;
  if (g.bicim === "ajan" && !ajan) throw new HttpHatasi(503, "ajan-yok", "Uzun iş biçimi bu modelde yok");
  if (ajan && calisanAjan >= EN_COK_AJAN) throw new HttpHatasi(429, "ajan-dolu", "Şu an başka uzun işler sürüyor. Biri bitince yeniden deneyin.");
  const eski = g.sohbetId ? await sohbetSahibi(c, g.sohbetId) : null, agentId = eski ? eski.agentId : g.agentId ?? null;
  const hedef = agentId === null ? await asistan(c.db) : await agentBul(c.db, agentId, k.kullaniciId);
  if (!agentKullanir(k, hedef)) throw new HttpHatasi(403, "izin-yok", "Bu agent size açık değil");
  const skiller = hedefSkilleri(await skillHavuzu(c.db), hedef), is = hedef.asistan ? null : { agentId: hedef.id, agentAdi: hedef.ad, serbestlik: hedef.serbestlik, calismaId: null, isler: [] };
  const tamKume = await hedefKumesi(c.db, hedef.araclar, skiller, is), hafif = secilen.hafif === true && !ajan;
  const metin = metinSuz(g.metin), bloklar = await iletiMetni(c, g, metin, skiller);
  if (hafif) hafifSigar(metin);

  const id = eski ? eski.id
    : Number((await c.db.query<{ id: number }>("INSERT INTO ai_sohbet (kullanici_id, baslik, agent_id) VALUES ($1, $2, $3) RETURNING id", [k.kullaniciId, metin.replace(/\s+/g, " ").slice(0, 70), hedef.asistan ? null : hedef.id])).rows[0]!.id);
  if (mesgul.has(id)) throw new HttpHatasi(409, "mesgul", "Bu sohbette önceki yanıt sürüyor");
  mesgul.add(id);
  if (ajan) calisanAjan++;

  const iptal = new AbortController(), baslangic = Date.now(), kullanim = { girdi: 0, cikti: 0, onbellek: 0 }, kullanilan: string[] = [];
  let model = secilen.model, durum = "hata", ilk = 0;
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
    const oncekiYazilar = async () => (await c.db.query<{ rol: Mesaj["role"]; metin: string }>("SELECT rol, metin FROM ai_mesaj WHERE sohbet_id = $1 AND id < $2 AND icerik IS NOT NULL AND metin IS NOT NULL ORDER BY id", [id, ilk])).rows;
    const kume = hafif ? hafifKume(tamKume, metin, { sayfa: g.sayfa, agent: !hedef.asistan, yontem: komutSkilli(metin, skiller)?.metin, onceki: gecmis.flatMap((m) => m.content).filter((b) => b.type === "tool_use").slice(-2).map((b) => String(b.name)) }) : tamKume;
    const yonergeEki = { ek: hedef.yonerge, ...(hedef.asistan ? {} : { is: { ad: hedef.ad, serbestlik: hedef.serbestlik, arkada: false } }) };
    const ortak = {
      sistem: hafif ? hafifYonerge(yonergeEki) : yonerge(skiller, yonergeEki), sinyal: iptal.signal,
      metin: (p: string) => yaz({ t: "metin", p }),
      aracYurut: async (cagri: AracCagrisi) => {
        const icAd = cagri.ad === "arac_calistir" && cagri.girdi && typeof (cagri.girdi as { ad?: unknown }).ad === "string" ? String((cagri.girdi as { ad: string }).ad) : null;
        kullanilan.push(icAd ?? cagri.ad);
        for (const a of aracBilgisi(kume, [{ type: "tool_use", name: cagri.ad }])) yaz({ t: "arac", ...a });
        const s = await kume.yurut(c, cagri), gorsel = s.hata ? null : kume.gorsel(cagri.ad, cagri.girdi, s.metin);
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
      const onceki = await oncekiYazilar();
      const s = await a.calistir({ ...ortak, araclar: kume.ajan, onceki, ileti: bloklar, oncekiGoruntuler: eskiGoruntuler.slice(-EN_COK_GORUNTU), altGorev: (ad) => yaz({ t: "altGorev", ad }) });
      await kaydet(s.mesajlar, s);
      return s;
    };
    const sonuc = ajan ? await uzunIs(ajan) : await turCalistir({
      ...ortak, saglayici: secilen.hizli!(), araclar: kume.tanimlar, enCokAdim: hafif ? Math.min(hedef.enCokAdim, HAFIF_ADIM) : hedef.enCokAdim, gecmis: [...(hafif ? hafifGecmis(await oncekiYazilar()) : gecmis), { role: "user", content: bloklar }], kaydet,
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
    if (ilk) await c.db.query("INSERT INTO ai_kayit (kullanici, sohbet_id, bicim, model, durum, araclar, girdi, cikti, onbellek, sure_ms, agent_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [k.kullaniciAdi, id, g.bicim, model, durum, kullanilan, kullanim.girdi, kullanim.cikti, kullanim.onbellek, Date.now() - baslangic, hedef.asistan ? null : hedef.id]).catch((e) => c.log("hata", "asistan kullanım kaydı yazılamadı", { istekId: c.istekId, hata: (e as Error).message }));
  }
  if (!c.yanit.destroyed) c.yanit.end();
}

export const aiRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/ai/durum", izin,
    async yurut(c) {
      const l = (await kisininModelleri(c, c.kimlik!.kullaniciAdi)).map((m) => ({ id: m.id, ad: m.ad, servis: m.servis, ajan: m.ajan !== undefined, yalnizAjan: !m.hizli, uyelikle: m.uyelikle, ...(m.hafif ? { hafif: true } : {}) })), ilk = l[0], k = c.kimlik!;
      const havuz = ilk ? await skillHavuzu(c.db) : [], komutlar = (h: Parameters<typeof hedefSkilleri>[1]) => hedefSkilleri(havuz, h).filter((s) => s.komut).map((s) => ({ komut: s.komut, baslik: s.baslik, aciklama: s.aciklama.split(/(?<=\.)\s/)[0] }));
      const hepsi = ilk ? await agentlar(c.db, k.kullaniciId) : [], asil = hepsi.find((a) => a.asistan);
      jsonYanit(c.yanit, 200, { hazir: ilk !== undefined, ajan: ilk?.ajan ?? false, yalnizAjan: ilk?.yalnizAjan ?? false, uyelikle: ilk?.uyelikle ?? false, model: ilk?.ad ?? null, modeller: l, komutlar: asil ? komutlar(asil) : [],
        agentlar: hepsi.filter((a) => !a.asistan && agentKullanir(k, a)).map((a) => ({ id: a.id, ad: a.ad, aciklama: a.aciklama, komutlar: komutlar(a) })) });
    },
  },
  {
    yontem: "GET", desen: "/api/ai/kisayollar", izin,
    async yurut(c) {
      const k = c.kimlik!;
      const agentHam = c.sorgu.get("agentId");
      let hedef;
      if (agentHam !== null && agentHam !== "") {
        const agentId = sayiParam(agentHam);
        hedef = await agentBul(c.db, agentId, k.kullaniciId);
        if (!agentKullanir(k, hedef)) throw new HttpHatasi(403, "izin-yok", "Bu agent size açık değil");
      } else {
        hedef = await asistan(c.db);
      }
      const kume = await hedefKumesi(c.db, hedef.araclar, [], null);
      const araclar = kisayolAracOzeti(kume.araclar);
      const izinli = firmaSuzgeci(k);
      const firmalar = (await c.db.query<{ id: number; kod: string; unvan: string }>(
        "SELECT id::int AS id, kod, unvan FROM firma WHERE aktif AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY kod, id",
        [izinli],
      )).rows;
      const sablonlar = await sablonKisayolOzeti(c.db);
      jsonYanit(c.yanit, 200, { araclar, firmalar, donemler: sonDonemler(istanbulGunu()), sablonlar });
    },
  },
  {
    yontem: "GET", desen: "/api/ai/sohbetler", izin,
    async yurut(c) {
      const r = await c.db.query("SELECT s.id::int AS id, s.baslik, s.son_mesaj AS son, a.ad AS agent FROM ai_sohbet s LEFT JOIN ai_agent a ON a.id = s.agent_id WHERE s.kullanici_id = $1 ORDER BY s.son_mesaj DESC LIMIT 100", [c.kimlik!.kullaniciId]);
      jsonYanit(c.yanit, 200, { liste: r.rows });
    },
  },
  {
    yontem: "GET", desen: "/api/ai/sohbetler/:id", izin,
    async yurut(c) {
      const s = await sohbetSahibi(c, sayiParam(c.params.id));
      const r = await c.db.query<{ rol: string; icerik: Blok[] | null; metin: string | null }>("SELECT rol, icerik, metin FROM ai_mesaj WHERE sohbet_id = $1 ORDER BY id", [s.id]);
      const kume = kumeYap((await butunAraclar(c.db)).map((x) => x.arac), []);
      // Araç sonucu taşıyan ara iletiler ekranda yer almaz.
      const tumBloklar = r.rows.flatMap((m) => m.icerik ?? []);
      const hatali = new Set(tumBloklar.filter((b) => b.type === "tool_result" && b.is_error).map((b) => String(b.tool_use_id)));
      const sonuclar = new Map<string, string>();
      for (const b of tumBloklar) {
        if (b.type !== "tool_result" || b.is_error) continue;
        const m = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.filter((p) => p?.type === "text").map((p) => String(p.text)).join("") : "";
        if (m) sonuclar.set(String(b.tool_use_id), m);
      }
      const mesajlar = r.rows.map((m) => ({ rol: m.rol, metin: m.metin ?? "", araclar: aracBilgisi(kume, m.icerik ?? []), gorseller: gorselBilgisi(kume, m.icerik ?? [], hatali, sonuclar), goruntuler: goruntuler(m.icerik ?? []).map((b) => String((b.source as { data: string }).data)) })).filter((m) => m.metin || m.araclar.length || m.gorseller.length);
      jsonYanit(c.yanit, 200, { id: s.id, baslik: s.baslik, agentId: s.agentId, mesajlar });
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
      if (!(await kisininModelleri(c, c.kimlik!.kullaniciAdi)).length) throw new HttpHatasi(503, "ai-kapali", "Asistan bu hesap için açık değil");
      const { jpeg, gizlenen } = await goruntuSuz(await govdeOku(c, GORUNTU_SINIRI));
      jsonYanit(c.yanit, 200, { id: goruntuBeklet(c.kimlik!.kullaniciId, jpeg), veri: jpeg.toString("base64"), gizlenen });
    },
  },
  {
    // Üretilmiş görsel raporu (PNG/PDF) yalnız sahibine ve yetkisi yetene verir.
    yontem: "GET", desen: "/api/ai/gorsel-rapor/:id", izin,
    async yurut(c) {
      const b = c.sorgu.get("bicim");
      if (b !== null && b !== "" && b !== "pdf" && b !== "png") {
        throw new HttpHatasi(422, "gecersiz-girdi", "Desteklenmeyen biçim. Yalnız png veya pdf istenebilir.");
      }
      const bicim = b === "pdf" || b === "png" ? b : undefined;
      const indir = c.sorgu.get("indir") === "1";
      const r = await gorselRaporIndir(c, String(c.params.id ?? ""), bicim);
      const guvenliAd = r.dosyaAdi.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
      const utf8Ad = encodeURIComponent(r.dosyaAdi);
      c.yanit.writeHead(200, {
        "content-type": r.mime,
        "content-length": String(r.icerik.length),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-disposition": `${indir ? "attachment" : "inline"}; filename="${guvenliAd}"; filename*=UTF-8''${utf8Ad}`,
      });
      c.yanit.end(r.icerik);
    },
  },
  {
    // Sohbete yüklenen belge/tablo (.xlsx, .xls, .csv, .pdf, .docx, .json, .xml, .txt).
    yontem: "POST", desen: "/api/ai/dosya", izin,
    async yurut(c) {
      if (!(await kisininModelleri(c, c.kimlik!.kullaniciAdi)).length) throw new HttpHatasi(503, "ai-kapali", "Asistan bu hesap için açık değil");
      const hamBaslik = String(c.istek.headers["x-dosya-adi"] ?? "dosya.txt");
      let dosyaAdi = hamBaslik;
      try { dosyaAdi = decodeURIComponent(hamBaslik); } catch { /* olduğu gibi */ }
      const icerik = await govdeOku(c, DOSYA_SINIRI);
      jsonYanit(c.yanit, 200, dosyaBeklet(c.kimlik!.kullaniciId, dosyaAdi, icerik));
    },
  },
  {
    // Persis AI tarafından üretilen ofis ve analiz çıktısı (xlsx, pdf, docx, pptx, csv, json, html, png).
    yontem: "GET", desen: "/api/ai/cikti/:id", izin,
    async yurut(c) {
      const r = await aiCiktiIndir(c, String(c.params.id ?? ""));
      const guvenliAd = r.dosyaAdi.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
      const utf8Ad = encodeURIComponent(r.dosyaAdi);
      const htmlMi = r.bicim === "html";
      c.yanit.writeHead(200, {
        "content-type": r.mime,
        "content-length": String(r.icerik.length),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-disposition": `attachment; filename="${guvenliAd}"; filename*=UTF-8''${utf8Ad}`,
        ...(htmlMi ? { "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'" } : {}),
      });
      c.yanit.end(r.icerik);
    },
  },
];
