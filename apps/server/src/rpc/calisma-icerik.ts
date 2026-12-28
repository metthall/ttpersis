/**
 * Çalışma alanı içerik tipleri: karar kaydı ve form (`alan:icerik`, `alan:karar*`, `alan:form*`). Görev panosu ayrı kanal istemez (görev durumudur).
 * Yetki alanın yetkisiyle aynı: okumak üye, yazmak DUZENLE üye ya da kişisel alanın sahibi. Form cevabı GORUNTULE üyeden de alınır;
 * sonuçları yalnız düzenleyen görür, herkes yalnız kendi cevabını görür. İçerik denetim izine yazılmaz.
 */
import { type Havuz, islem } from "@bordro/db-pg";
import { z } from "zod";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const metin = (n: number) => z.string().max(n).default("");

const soru = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,20}$/),
  etiket: z.string().trim().min(1).max(200),
  tur: z.enum(["METIN", "UZUN", "SAYI", "SECIM", "EVET_HAYIR"]),
  secenekler: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  zorunlu: z.boolean().default(false),
});
type Soru = z.infer<typeof soru>;

/** Cevapları sorulara göre doğrular; fazlalık atılır. */
function cevapKontrol(sorular: Soru[], ham: Record<string, unknown>): Record<string, string | number | boolean> {
  const c: Record<string, string | number | boolean> = {};
  for (const s of sorular) {
    const v = ham[s.id];
    const bos = v === undefined || v === null || v === "";
    if (bos) { if (s.zorunlu) throw hata422(`"${s.etiket}" zorunlu`); continue; }
    if (s.tur === "SAYI") { const n = typeof v === "number" ? v : Number(v); if (!Number.isFinite(n)) throw hata422(`"${s.etiket}" sayı olmalı`); c[s.id] = n; }
    else if (s.tur === "EVET_HAYIR") { if (typeof v !== "boolean") throw hata422(`"${s.etiket}" evet/hayır olmalı`); c[s.id] = v; }
    else if (s.tur === "SECIM") { if (typeof v !== "string" || !s.secenekler?.includes(v)) throw hata422(`"${s.etiket}" için listeden seçin`); c[s.id] = v; }
    else { if (typeof v !== "string" || v.length > (s.tur === "UZUN" ? 2000 : 300)) throw hata422(`"${s.etiket}" çok uzun`); c[s.id] = v; }
  }
  return c;
}

export const icerikKanallari = {
  /** Alanın karar kayıtları ve formları. Form için: kendi cevabım var mı, kaç cevap (yalnız düzenleyene). */
  async icerik(db: Havuz, k: Kimlik, a: unknown[]) {
    const { alanId } = dogrula(z.object({ alanId: id }), a[0]);
    const { yetki } = await alanKapisi(db, k, alanId, "oku");
    const duzenle = yetki === "SAHIP" || yetki === "DUZENLE" || yetki === "YONETICI";
    const kararlar = (await db.query(
      `SELECT d.id, d.baslik, d.baglam, d.secenekler, d.karar, d.gerekce, d.durum, to_char(d.karar_tarihi,'YYYY-MM-DD') AS "kararTarihi", u.ad_soyad AS yazan
         FROM calisma_karar d JOIN kullanici u ON u.id = d.olusturan_id WHERE d.alan_id = $1 ORDER BY d.olusturma DESC`, [alanId])).rows;
    const formlar = (await db.query(
      `SELECT f.id, f.baslik, f.aciklama, f.sorular, f.acik, f.gorev_olustur AS "gorevOlustur",
              (SELECT cevaplar FROM calisma_form_cevap c WHERE c.form_id = f.id AND c.kullanici_id = $2) AS "benimCevabim",
              (SELECT count(*)::int FROM calisma_form_cevap c WHERE c.form_id = f.id) AS "cevapSayisi"
         FROM calisma_form f WHERE f.alan_id = $1 ORDER BY f.olusturma DESC`, [alanId, k.kullaniciId])).rows;
    return {
      kararlar: kararlar.map((r) => ({ ...r, id: Number(r.id) })),
      formlar: formlar.map((r) => ({ ...r, id: Number(r.id), cevapSayisi: duzenle ? r.cevapSayisi : null })),
    };
  },

  async kararKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({
      id: id.optional(), alanId: id, baslik: z.string().trim().min(1).max(200), baglam: metin(5000), secenekler: metin(5000), karar: metin(5000), gerekce: metin(5000),
      durum: z.enum(["ONERILDI", "KABUL", "RED", "GECERSIZ"]).default("ONERILDI"), kararTarihi: z.string().regex(TARIH).nullish(),
    }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    if (g.id) {
      const r = await db.query("UPDATE calisma_karar SET baslik=$3, baglam=$4, secenekler=$5, karar=$6, gerekce=$7, durum=$8, karar_tarihi=$9, guncelleme=now() WHERE id=$1 AND alan_id=$2",
        [g.id, g.alanId, g.baslik, g.baglam, g.secenekler, g.karar, g.gerekce, g.durum, g.kararTarihi ?? null]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Karar kaydı bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_karar (alan_id, baslik, baglam, secenekler, karar, gerekce, durum, karar_tarihi, olusturan_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
      [g.alanId, g.baslik, g.baglam, g.secenekler, g.karar, g.gerekce, g.durum, g.kararTarihi ?? null, k.kullaniciId])).rows[0]!;
    return { id: Number(r.id) };
  },
  async kararSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM calisma_karar WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },

  async formKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({
      id: id.optional(), alanId: id, baslik: z.string().trim().min(1).max(200), aciklama: metin(2000), acik: z.boolean().default(true), gorevOlustur: z.boolean().default(false),
      sorular: z.array(soru).min(1).max(40),
    }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    if (new Set(g.sorular.map((s) => s.id)).size !== g.sorular.length) throw hata422("Soru kimlikleri benzersiz olmalı");
    for (const s of g.sorular) if (s.tur === "SECIM" && (s.secenekler?.length ?? 0) < 2) throw hata422(`"${s.etiket}" için en az iki seçenek verin`);
    if (g.id) {
      const r = await db.query("UPDATE calisma_form SET baslik=$3, aciklama=$4, sorular=$5::jsonb, acik=$6, gorev_olustur=$7, guncelleme=now() WHERE id=$1 AND alan_id=$2", [g.id, g.alanId, g.baslik, g.aciklama, JSON.stringify(g.sorular), g.acik, g.gorevOlustur]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Form bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_form (alan_id, baslik, aciklama, sorular, acik, gorev_olustur, olusturan_id) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7) RETURNING id",
      [g.alanId, g.baslik, g.aciklama, JSON.stringify(g.sorular), g.acik, g.gorevOlustur, k.kullaniciId])).rows[0]!;
    return { id: Number(r.id) };
  },
  async formSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM calisma_form WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },

  /** Üyenin (GORUNTULE dahil) kendi cevabı; yeniden göndermek günceller. Kapalı forma cevap alınmaz. */
  async formCevapla(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, formId: id, cevaplar: z.record(z.string(), z.unknown()) }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const f = (await db.query<{ baslik: string; sorular: Soru[]; acik: boolean; gorev_olustur: boolean }>("SELECT baslik, sorular, acik, gorev_olustur FROM calisma_form WHERE id = $1 AND alan_id = $2", [g.formId, g.alanId])).rows[0];
    if (!f) throw new HttpHatasi(404, "bulunamadi", "Form bulunamadı");
    if (!f.acik) throw new HttpHatasi(409, "form-kapali", "Bu form cevaba kapalı");
    const c = cevapKontrol(f.sorular, g.cevaplar);
    let gorevAcildi = false;
    await islem(db, async (q) => {
      const onceki = (await q.query<{ gorev_id: number | null }>("SELECT gorev_id FROM calisma_form_cevap WHERE form_id = $1 AND kullanici_id = $2", [g.formId, k.kullaniciId])).rows[0];
      let gorevId = onceki?.gorev_id ?? null;
      if (f.gorev_olustur) {
        // Talep formu: ilk gönderim alanda görev açar (görüntüleyici üye de talep gönderebilir); yeniden gönderim aynı görevin açıklamasını günceller.
        const ozet = f.sorular.map((s) => `${s.etiket}: ${typeof c[s.id] === "boolean" ? (c[s.id] ? "Evet" : "Hayır") : (c[s.id] ?? "—")}`).join("\n").slice(0, 2000);
        const baslik = `${f.baslik} — ${k.adSoyad ?? k.kullaniciAdi}`.slice(0, 200);
        const guncel = gorevId ? (await q.query("UPDATE calisma_gorev SET baslik=$2, aciklama=$3, guncelleme=now() WHERE id=$1", [gorevId, baslik, ozet])).rowCount : 0;
        if (!guncel) {
          gorevId = Number((await q.query<{ id: number }>("INSERT INTO calisma_gorev (alan_id, baslik, aciklama, olusturan_id) VALUES ($1,$2,$3,$4) RETURNING id", [g.alanId, baslik, ozet, k.kullaniciId])).rows[0]!.id);
          gorevAcildi = true;
        }
      }
      await q.query(`INSERT INTO calisma_form_cevap (form_id, kullanici_id, cevaplar, gorev_id) VALUES ($1,$2,$3::jsonb,$4)
                     ON CONFLICT (form_id, kullanici_id) DO UPDATE SET cevaplar = EXCLUDED.cevaplar, gorev_id = EXCLUDED.gorev_id, guncelleme = now()`, [g.formId, k.kullaniciId, JSON.stringify(c), gorevId]);
    });
    return { gorevAcildi };
  },

  /** Tüm cevaplar: yalnız düzenleyen (yazma yetkisi) görür. */
  async formSonuc(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, formId: id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    const r = await db.query(`SELECT u.ad_soyad AS kisi, c.cevaplar, c.guncelleme FROM calisma_form_cevap c
                               JOIN calisma_form f ON f.id = c.form_id JOIN kullanici u ON u.id = c.kullanici_id
                              WHERE c.form_id = $1 AND f.alan_id = $2 ORDER BY c.guncelleme`, [g.formId, g.alanId]);
    return r.rows;
  },
};
