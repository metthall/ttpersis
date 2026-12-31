/**
 * Agentların iş yapan araçları. Asistana VERİLMEZ. İş, otomasyonun "Yap" adımlarıyla aynı koddan geçer (otomasyon/eylemler.ts):
 * agentın serbestliğine göre yapılır, onay kutusuna düşer ya da yalnız hazırlanır. E-posta, ödeme, izin, avans ve bordro her durumda onay bekler.
 */
import type { AiCalismaIsi, Serbestlik } from "@bordro/db/ai-gelistirme";
import { dugumTanimi, istanbulTarihi, type Oge } from "@bordro/db/akis";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { tamAyarli } from "../otomasyon/adim.js";
import { hazirla, uygula, type Eylem } from "../otomasyon/eylemler.js";
import { kaynakCalistir } from "../otomasyon/kaynaklar.js";
import { oneriYaz } from "../otomasyon/motor.js";
import type { Ctx } from "../sunucu.js";
import { donem, id, tarih } from "./arac-ortak.js";

/** Bir agent çalışmasının iş yapma koşulları */
export interface IsOrtami { agentId: number | null; agentAdi: string; serbestlik: Serbestlik; calismaId: number | null; isler: AiCalismaIsi[] }
export interface EylemAraci { modul: string; etiket: string; sayfa: string | null; aciklama: string; girdi: z.ZodObject; /** Otomasyon adımı, ayarları ve kaydı */ kur(g: never): { tur: string; ayar: Record<string, unknown>; oge?: Oge; personelId?: number } }
const eylem = <S extends z.ZodObject>(a: { modul: string; etiket: string; sayfa: string | null; aciklama: string; girdi: S; kur(g: z.infer<S>): ReturnType<EylemAraci["kur"]> }): EylemAraci => a as unknown as EylemAraci;

/** Bir çalışmada en çok bu kadar iş; şaşırmış bir model listeyi doldurmasın. */
const EN_COK_IS = 30;
const baslik = z.string().trim().min(1).max(200), uzun = z.string().max(4000), gun = z.number().int().min(-366).max(366), tl = z.number().positive().max(1e9);

export const EYLEM_ARACLARI: Record<string, EylemAraci> = {
  uyari_ver: eylem({ modul: "Otomasyon", etiket: "Uyarı ver", sayfa: "otomasyon", girdi: z.object({ baslik, ayrinti: uzun.optional() }),
    aciklama: "Agentın sahibine Onay kutusu'nda okunacak bir uyarı bırakır. Bir şey yapılmasını istemiyor, yalnız haber veriyorsan kullan.",
    kur: (g) => ({ tur: "uyari", ayar: { metin: "{m}", aciklama: "{a}" }, oge: { m: g.baslik, a: g.ayrinti ?? "" } }) }),
  gorev_ac: eylem({ modul: "Çalışma Alanları", etiket: "Görev aç", sayfa: "calismaAlanlari", girdi: z.object({ baslik, ayrinti: uzun.optional(), kacGunSonra: gun.optional().describe("Son tarih bugünden kaç gün sonra; varsayılan 1"), calismaAlaniId: id.optional().describe("calisma_alanlari aracından; verilmezse kişisel alan"), personelId: id.optional().describe("Görev bir çalışanla ilgiliyse") }),
    aciklama: "Çalışma alanının görev panosuna görev yazar. Birbiriyle ilgili çok sayıda kayıt için tek görev aç, ayrıntıda listele.",
    kur: (g) => ({ tur: "gorev", ayar: { metin: "{m}", aciklama: "{a}", gun: g.kacGunSonra ?? 1, alanId: g.calismaAlaniId ?? null }, oge: { m: g.baslik, a: g.ayrinti ?? "" }, personelId: g.personelId }) }),
  takvime_ekle: eylem({ modul: "Takvim", etiket: "Takvime ekle", sayfa: "ofisTakvim", girdi: z.object({ baslik, aciklama: uzun.optional(), tarih }),
    aciklama: "Ofis takvimine tüm gün süren bir etkinlik yazar.",
    kur: (g) => ({ tur: "takvim", ayar: { metin: "{m}", aciklama: "{a}", tarih: "t", gun: 0 }, oge: { m: g.baslik, a: g.aciklama ?? "", t: g.tarih } }) }),
  not_yaz: eylem({ modul: "Çalışma Alanları", etiket: "Not yaz", sayfa: "calismaAlanlari", girdi: z.object({ baslik, metin: z.string().min(1).max(20_000), calismaAlaniId: id.optional().describe("Verilmezse kişisel alan") }),
    aciklama: "Çalışma alanına not kaydeder (ay özeti, karar, rapor metni).",
    kur: (g) => ({ tur: "not", ayar: { metin: "{m}", aciklama: "{a}", alanId: g.calismaAlaniId ?? null }, oge: { m: g.baslik, a: g.metin } }) }),
  kanala_yaz: eylem({ modul: "Çalışma Alanları", etiket: "Kanala yaz", sayfa: "calismaAlanlari", girdi: z.object({ kanalId: id, metin: z.string().min(1).max(4000) }),
    aciklama: "Çalışma alanı kanalına ileti gönderir; kanaldaki herkes görür.",
    kur: (g) => ({ tur: "ileti", ayar: { kanalId: g.kanalId, metin: "{m}" }, oge: { m: g.metin } }) }),
  belge_uret: eylem({ modul: "Belge Stüdyosu", etiket: "Belge üret", sayfa: "belgeStudyosu", girdi: z.object({ sablonId: id, personelId: id }),
    aciklama: "Word şablonundan bir çalışan için belge üretip özlük dosyasına ekler.",
    kur: (g) => ({ tur: "belge", ayar: { sablonId: g.sablonId }, personelId: g.personelId }) }),
  eposta_hazirla: eylem({ modul: "E-posta", etiket: "E-posta hazırla", sayfa: null, girdi: z.object({ konu: baslik, metin: z.string().min(1).max(20_000), personelId: id.optional().describe("Çalışanın kartındaki adrese"), adres: z.string().max(500).optional().describe("personelId yoksa alıcı adresi"), gmail: z.boolean().optional().describe("true: onaylanınca bağlı Gmail hesabından gönderilir; yoksa posta programında taslak açılır"), raporId: z.uuid().optional().describe("gorsel_rapor aracından dönen raporId; yalnız gmail: true ise PNG/PDF eki olarak gönderilir") }),
    aciklama: "E-posta hazırlar. Hiçbir zaman kendiliğinden gitmez; Onay kutusu'nda onaylanınca gönderilir.",
    kur: (g) => {
      if (!g.personelId && !g.adres) throw new HttpHatasi(422, "gecersiz-girdi", "personelId ya da adres verin");
      return { tur: "eposta", ayar: { kime: g.personelId ? "personel" : "adres", adres: "{e}", metin: "{m}", aciklama: "{a}", yol: g.gmail ? "gmail" : "taslak", ...(g.raporId ? { raporId: "{r}" } : {}) }, oge: { m: g.konu, a: g.metin, e: g.adres ?? "", ...(g.raporId ? { r: g.raporId } : {}) }, personelId: g.personelId };
    } }),
  odeme_oner: eylem({ modul: "Finans", etiket: "Ödeme öner", sayfa: "finans", girdi: z.object({ baslik, tutar: tl.describe("TL"), firmaId: id, kacGunSonra: gun.optional().describe("Vade bugünden kaç gün sonra; varsayılan 0"), aciklama: uzun.optional(), personelId: id.optional() }),
    aciklama: "Ödeme Planı'na kayıt önerir; onaylanınca yazılır.",
    kur: (g) => ({ tur: "odeme", ayar: { metin: "{m}", aciklama: "{a}", tutar: "tutar", gun: g.kacGunSonra ?? 0 }, oge: { m: g.baslik, a: g.aciklama ?? "", tutar: g.tutar.toFixed(2), firmaId: g.firmaId }, personelId: g.personelId }) }),
  izin_oner: eylem({ modul: "İzin & Avans", etiket: "İzin kaydı öner", sayfa: "izin", girdi: z.object({ personelId: id, tur: z.enum(["YILLIK", "ALACAK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"]), baslangic: tarih, bitis: tarih, aciklama: z.string().max(300).optional() }),
    aciklama: "İzin kaydı önerir; onaylanınca İzin & Avans'a yazılır. Kilitli aya dokunan kayıt reddedilir.",
    kur: (g) => ({ tur: "izinKaydi", ayar: { tur: g.tur, baslangic: "b1", bitis: "b2", aciklama: "{a}" }, oge: { a: g.aciklama ?? "", b1: g.baslangic, b2: g.bitis }, personelId: g.personelId }) }),
  avans_oner: eylem({ modul: "İzin & Avans", etiket: "Avans öner", sayfa: "izin", girdi: z.object({ personelId: id, tutar: tl.describe("TL"), kesintiDonemi: donem, aciklama: z.string().max(300).optional() }),
    aciklama: "Avans kaydı önerir; onaylanınca İzin & Avans'a yazılır.",
    kur: (g) => ({ tur: "avansKaydi", ayar: { tutar: "tutar", donem: g.kesintiDonemi, aciklama: "{a}" }, oge: { a: g.aciklama ?? "", tutar: g.tutar.toFixed(2) }, personelId: g.personelId }) }),
  bordro_tutari_oner: eylem({ modul: "Aylık Bordro", etiket: "Bordroya tutar öner", sayfa: "bordro", girdi: z.object({ personelId: id, kalem: z.string().min(1).max(80).describe("Bordrodaki net ödeme kaleminin adı"), tutar: tl.describe("Net TL"), donem }),
    aciklama: "Bir çalışanın bordrosuna net ödeme önerir. Önce Onay kutusu'nda, sonra Aylık Bordro'da ayrıca onaylanır; bordroya doğrudan yazmaz.",
    kur: (g) => ({ tur: "bordroKalemi", ayar: { kalem: g.kalem, tutar: "tutar", donem: g.donem }, oge: { tutar: g.tutar.toFixed(2) }, personelId: g.personelId }) }),
};

const kaydet = (o: IsOrtami, e: Eylem, durum: AiCalismaIsi["durum"], sonuc: string) => { o.isler.push({ tur: e.tur, metin: e.metin, aciklama: e.aciklama ?? "", ozet: e.ozet, durum, sonuc }); };

/** Hazırlanmış işi agentın serbestliğine göre yapar, onaya gönderir ya da yalnız kaydeder. Dönen metin modele gider. */
export async function isYap(c: Ctx, o: IsOrtami, e: Eylem, oge: Oge, onay: "daima" | "secilir" | "bilgi"): Promise<string> {
  if (o.isler.length >= EN_COK_IS) throw new HttpHatasi(422, "cok-is", `Bir çalışmada en çok ${EN_COK_IS} iş yapılabilir. Kalanları sonucunda listele.`);
  if (o.serbestlik === "hazirla") { kaydet(o, e, "hazirlandi", "Yapılmadı"); return "Hazırlandı, yapılmadı (bu çalışma yazmaz). Sonucunda belirt."; }
  if (onay !== "secilir" || o.serbestlik === "sor") {
    const no = await oneriYaz(c.db, { akis: { id: null, ad: o.agentAdi, firma_id: null, olay: null, tetik: "agent" }, calismaId: null, dugumId: "agent", atanan: c.kimlik!.kullaniciId, son: null, oge: { ...oge, _anahtar: `agent:${o.agentId ?? 0}:${o.calismaId ?? 0}` }, eylem: e });
    kaydet(o, e, onay === "bilgi" ? "yapildi" : "onayda", `Onay kutusu #${no}`);
    return onay === "bilgi" ? "Uyarı bırakıldı." : "Onay kutusuna gönderildi; henüz yapılmadı.";
  }
  const s = await uygula(c, e, o.agentAdi, 0);
  await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_agent", kayitId: o.agentId ?? undefined, olay: "AGENT_IS", yeni: { agent: o.agentAdi, calismaId: o.calismaId, tur: e.tur, metin: e.metin, sonuc: s.sonuc }, ip: c.ip });
  kaydet(o, e, "yapildi", s.sonuc);
  return `Yapıldı: ${s.sonuc}`;
}

export async function eylemYurut(c: Ctx, o: IsOrtami, a: EylemAraci, g: unknown): Promise<string> {
  const { tur, ayar, oge = {}, personelId } = a.kur(g as never), bugun = istanbulTarihi(new Date()), ortam = { c, akisFirma: null, bugun };
  // Kişinin adı ve firması programdan okunur; agentın göremediği kişi için iş hazırlanmaz.
  const kisi: Oge | undefined = personelId ? (await kaynakCalistir(ortam, "personelKarti", ["personel.oku"], {}, { personelId }))[0] : undefined;
  if (personelId && !kisi) throw new HttpHatasi(422, "bulunamadi", "Personel bulunamadı ya da bu kişiyi görme yetkisi yok");
  const kayit: Oge = { _tarih: bugun, ...(kisi ? { personelId: kisi.personelId!, firmaId: kisi.firmaId!, adSoyad: kisi.adSoyad! } : {}), ...oge };
  const e = await hazirla(ortam, tamAyarli({ id: "agent", data: { tur, ayar } }), kayit);
  const { m: _m, a: _a, e: _e, t: _t, b1: _1, b2: _2, ...gorunen } = kayit;
  return isYap(c, o, e, gorunen, dugumTanimi(tur)!.onay!);
}
