/**
 * Maaş Çalışmaları (`maas:*`): çalışma alanları kullanıcıya ait tek belge olarak sunucuda saklanır (masaüstünde yerel dosya).
 * - Varsayılan yalnız sahibi görür; başkası okuyamaz/yazamaz (kullanıcı kimliği oturumdan gelir, istekten değil).
 * - Okuma/yazma `bordro.oku` + `alan.ucret` ister (içerik maaş verisi); TC/IBAN içeriğe alınmaz (modül verisi bunları taşımaz).
 * - `maas:modulVeri` maaş listesini (finans) firma kapsamı ve alan izinleriyle verir.
 * - Python betikleri sunucuda ÇALIŞTIRILMAZ (kanal yok; web'de betik yapıtı gizli). Paylaşım: AÇIK (ekranda yok).
 */
import { islem, type Havuz } from "@bordro/db-pg";
import { maasListesiKaynagi } from "@bordro/db/finans-rapor";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { finansKanallari } from "./finans.js";

/** Sunucunun tek istek sınırı 1 MB (http.ts GOVDE_SINIRI); JSON kaçışları için pay bırakılır. */
const ENCOK_BOYUT = 700_000;

export const maasKanallari = {
  async oku(db: Havuz, k: Kimlik): Promise<string | null> {
    const r = (await db.query<{ icerik: string }>("SELECT icerik FROM maas_calisma WHERE kullanici_id = $1", [k.kullaniciId])).rows[0];
    return r?.icerik ?? null;
  },

  async yaz(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const json = a[0];
    if (typeof json !== "string") throw new HttpHatasi(422, "gecersiz-girdi", "Çalışma alanı metin (JSON) olmalı");
    const boyut = Buffer.byteLength(json, "utf8");
    if (boyut > ENCOK_BOYUT) throw new HttpHatasi(413, "cok-buyuk", "Çalışma alanları sunucu sürümünde en çok yaklaşık 700 KB tutabilir; büyük tabloları silin");
    let o: unknown;
    try { o = JSON.parse(json); } catch { throw new HttpHatasi(422, "gecersiz-girdi", "Çalışma alanı geçerli JSON değil"); }
    if (!o || typeof o !== "object" || !Array.isArray((o as { alanlar?: unknown }).alanlar)) throw new HttpHatasi(422, "gecersiz-girdi", "Çalışma alanı biçimi geçersiz");
    await islem(db, async (q) => {
      const eski = (await q.query<{ boyut: number }>("SELECT boyut FROM maas_calisma WHERE kullanici_id = $1", [k.kullaniciId])).rows[0];
      await q.query(
        `INSERT INTO maas_calisma (kullanici_id, icerik, boyut) VALUES ($1, $2, $3)
         ON CONFLICT (kullanici_id) DO UPDATE SET icerik = EXCLUDED.icerik, boyut = EXCLUDED.boyut, guncelleme = now()`, [k.kullaniciId, json, boyut]);
      // İçerik denetim izine yazılmaz (maaş verisi içerebilir); yalnız kim, ne zaman, kaç bayt.
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maas_calisma", kayitId: k.kullaniciId, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ? { boyut: eski.boyut } : undefined, yeni: { boyut }, ip });
    });
  },

  async modulVeri(db: Havuz, k: Kimlik, a: unknown[]) {
    if (a[0] !== "maasListesi") throw new HttpHatasi(422, "gecersiz-girdi", `Bilinmeyen modül verisi: ${String(a[0])}`);
    return maasListesiKaynagi(await finansKanallari.maasListesi(db, k, a.slice(1)));
  },
};
