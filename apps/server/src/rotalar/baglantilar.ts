/**
 * Yönetim sayfası > Bağlantılar: dış sistemlerle bağlantıların durumu ve son hatası. YALNIZ OKUR.
 * Parola, anahtar, belirteç, bağlantı adresi ve klasör yolu dönmez; hata metinleri temizlenir. Ayarları ilgili program ekranındadır.
 */
import { apiAyari } from "../api/kapi.js";
import { servisleriNormallestir, type GoogleEtkinServisler } from "../google/oauth.js";
import { baglantilar as aiBaglantilari, uyelikSahibi } from "../ai/modeller.js";
import { BAGLANTI_TURLERI } from "@bordro/db/akis";
import { baglantilar as disBaglantilar } from "../baglanti/depo.js";
import { jsonYanit } from "../http.js";
import { izinVar } from "../kimlik.js";
import type { Rota } from "../sunucu.js";
import { driveDurumuOku } from "../yedek-zamanlayici.js";
import { hataTemizle, kaynakDurumlari } from "./isler.js";

export type BaglantiDurumu = "bagli" | "dikkat" | "hata" | "kapali";
interface Baglanti { kod: string; ad: string; neIcin: string; durum: BaglantiDurumu; ayrintilar: string[]; son: Date | string | null; hata: string | null; nereden: string }

/** docs/sunucu/baglantilar.md ile aynı liste; henüz yazılmamış olanlar. */
const PLANLI: ReadonlyArray<[string, string]> = [["Sunucu uyarıları", "Sunucu uyarılarını e-posta ya da Telegram ile gönderme"], ["Multinet", "Yemek kartı verisi"]];
const SERVIS_ADI = { gmail: "Gmail", drive: "Drive", takvim: "Takvim", sheets: "Sheets", gmailOku: "Gelen e-postaları okuma" } as const;

export const baglantilarRotasi: Rota = {
  yontem: "GET", desen: "/api/baglantilar", izin: "kullanici.yonet",
  async yurut(c) {
    const k = c.kimlik!, klasor = process.env.TT_BACKUP_DIR?.trim(), liste: Baglanti[] = [];

    const d = klasor ? driveDurumuOku(klasor) : null;
    const taze = Boolean(d?.sonBasari && Date.now() - new Date(d.sonBasari).getTime() <= 48 * 3_600_000);
    liste.push({
      kod: "drive", ad: "Google Drive yedek kopyası", neIcin: "Şifreli yedeklerin ikinci kopyası",
      durum: !d ? "kapali" : taze ? "bagli" : d.tamam === false ? "hata" : "dikkat",
      ayrintilar: d?.adet ? [`Drive klasöründe ${d.adet} yedek`] : [], son: d?.sonBasari ?? null, hata: d?.tamam === false ? hataTemizle(d.hata) : null,
      nereden: "Sunucuda ttpersis menüsü, 9 > 11 ve 12",
    });

    // Yalnız durum sütunları okunur; şifreli belirteç ve anahtar sütunları bu sorguya eklenmez.
    const g = (await c.db.query<{ durum: string; hesap_eposta: string | null; etkin_servisler: Partial<GoogleEtkinServisler> | null; son_hata: string | null; baglanti_zamani: Date | null }>(
      "SELECT durum, hesap_eposta, etkin_servisler, son_hata, baglanti_zamani FROM google_baglanti WHERE id = 1")).rows[0];
    const servisler = servisleriNormallestir(g?.etkin_servisler), googleAcik = g !== undefined && g.durum !== "BAGLI_DEGIL";
    liste.push({
      kod: "google", ad: "Google Workspace", neIcin: "E-posta gönderme, Drive, Takvim ve Sheets",
      durum: !googleAcik ? "kapali" : g.durum === "BAGLI" ? "bagli" : "hata",
      ayrintilar: googleAcik ? [
        ...(g.hesap_eposta && izinVar(k, "google.yonet") ? [`Hesap: ${g.hesap_eposta}`] : []),
        `Açık servisler: ${(Object.keys(SERVIS_ADI) as Array<keyof typeof SERVIS_ADI>).filter((s) => servisler[s]).map((s) => SERVIS_ADI[s]).join(", ") || "yok"}`,
      ] : [],
      son: googleAcik ? g.baglanti_zamani : null,
      hata: googleAcik && g.durum !== "BAGLI" ? hataTemizle(g.son_hata) ?? (g.durum === "SURESI_DOLDU" ? "Bağlantının süresi doldu; yeniden bağlanın" : "Bağlantı çalışmıyor") : null,
      nereden: "Programda Ayarlar > Google Workspace",
    });

    const api = await apiAyari(c.db);
    const a = (await c.db.query<{ etkin: number; son: Date | null; istek: number; hatali: number }>(
      `SELECT (SELECT count(*)::int FROM api_anahtar WHERE iptal_zamani IS NULL AND bitis >= (now() AT TIME ZONE 'Europe/Istanbul')::date) AS etkin, (SELECT max(zaman) FROM api_gunluk) AS son,
              (SELECT count(*)::int FROM api_gunluk WHERE zaman > now() - interval '24 hours') AS istek, (SELECT count(*)::int FROM api_gunluk WHERE zaman > now() - interval '24 hours' AND kod >= 500) AS hatali`)).rows[0]!;
    liste.push({
      kod: "api", ad: "Dış API ve MCP", neIcin: "Başka programların ve yapay zekâ araçlarının salt okunur bağlanması",
      durum: !api.acik ? "kapali" : a.hatali ? "dikkat" : "bagli",
      ayrintilar: [`${a.etkin} geçerli anahtar`, ...(api.acik ? [`Son 24 saatte ${a.istek} istek`] : [])], son: a.son, hata: api.acik && a.hatali ? `Son 24 saatte ${a.hatali} istek sunucu hatasıyla bitti` : null,
      nereden: "Programda Yönetim > API",
    });

    const ai = (await c.db.query<{ son: Date | null; soru: number; son_durum: string | null }>(
      `SELECT (SELECT max(zaman) FROM ai_kayit WHERE durum = 'bitti') AS son, (SELECT count(*)::int FROM ai_kayit WHERE zaman > now() - interval '24 hours') AS soru,
              (SELECT durum FROM ai_kayit WHERE durum <> 'durduruldu' ORDER BY id DESC LIMIT 1) AS son_durum`)).rows[0]!;
    const aiHata = { anahtar: "Anahtar kabul edilmedi ya da hesapta bakiye yok", baglanti: "Servise ulaşılamıyor", model: "Seçili model bulunamadı", yogun: "Servis yoğun ya da kullanım sınırına ulaşıldı", hata: "Son yanıt hatayla bitti" }[ai.son_durum ?? ""] ?? null;
    const ekranda = (await aiBaglantilari(c.db)).filter((b) => b.etkin), aiVar = c.ai !== null || c.chatgpt.girisVar || ekranda.length > 0;
    liste.push({
      kod: "ai", ad: "Yapay zekâ asistanı", neIcin: "Program içinde soru yanıtlama",
      durum: !aiVar ? "kapali" : aiHata ? "hata" : "bagli",
      ayrintilar: aiVar ? [...(c.ai ? [`Dosyadaki model: ${c.ai.model}`, ...(c.ai.yalnizUyelik ? [] : ["API anahtarı var"]), ...(c.ai.uyelik ? [`Claude üyeliği: yalnız ${c.ai.uyelik.kullanici}`] : [])] : []), ...(c.chatgpt.girisVar ? [`ChatGPT üyeliği: yalnız ${uyelikSahibi()}`] : []), ...ekranda.map((b) => `${b.ad}: ${b.modeller.length} model`), `Son 24 saatte ${ai.soru} soru`] : [], son: ai.son, hata: aiVar ? aiHata : null,
      nereden: "Programda AI > Modeller; Claude için ayrıca sunucuda config\\secrets\\integrations\\anthropic-api-key ya da claude-oauth-token dosyası",
    });

    for (const b of await disBaglantilar(c.db)) liste.push({
      kod: `dis-${b.id}`, ad: b.ad, neIcin: BAGLANTI_TURLERI[b.tur].aciklama, durum: !b.acik ? "kapali" : b.sonHata ? "hata" : b.sonBasari ? "bagli" : "dikkat", ayrintilar: [BAGLANTI_TURLERI[b.tur].ad], son: b.sonBasari, hata: b.acik ? hataTemizle(b.sonHata) : null, nereden: "Programda AI > Bağlantılar",
    });

    const kaynaklar = await kaynakDurumlari(c.db, k);
    jsonYanit(c.yanit, 200, { liste, kaynaklar, planli: PLANLI.map(([ad, neIcin]) => ({ ad, neIcin })) });
  },
};
