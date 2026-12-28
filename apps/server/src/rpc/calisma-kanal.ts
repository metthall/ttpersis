/**
 * Çalışma alanı kanalları (`alan:kanal*`, `alan:mesaj*`). Yalnız EKİP alanında; kanalı yalnız `calisma.ekipYonet` açar/arşivler.
 * Açık kanalı alanın bütün üyeleri okur; özel kanalı yalnız listelenen üyeler (alan üyesi olmak şart). DUZENLE üye yazar, GORUNTULE üye okur.
 * Yönetici üye olmadan mesaj göremez. Mesaj metni denetim izine yazılmaz. İlk sürümde anlık iletim yoktur: ekran 4 sn'de bir yoklar.
 */
import { type Havuz, islem } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const yok = () => new HttpHatasi(404, "bulunamadi", "Kanal bulunamadı");

interface KanalSatiri { id: number; alan_id: number; ad: string; aciklama: string | null; ozel: boolean; arsivde: boolean }

/** Kanalı ve çağıranın yetkisini çözer; erişemiyorsa 404 (varlığı sızdırılmaz). */
async function kanalKapisi(db: Havuz, k: Kimlik, kanalId: number, gerek: "oku" | "yaz") {
  const c = (await db.query<KanalSatiri>("SELECT id, alan_id, ad, aciklama, ozel, arsivde FROM calisma_kanal WHERE id = $1", [kanalId])).rows[0];
  if (!c) throw yok();
  c.id = Number(c.id); c.alan_id = Number(c.alan_id);
  const { alan } = await alanKapisi(db, k, c.alan_id, gerek);       // üye değilse 404, yazma yetkisi yoksa 403
  if (alan.tur !== "EKIP") throw yok();
  if (c.ozel && (await db.query("SELECT 1 FROM calisma_kanal_uye WHERE kanal_id = $1 AND kullanici_id = $2", [c.id, k.kullaniciId])).rowCount !== 1) throw yok();
  if (gerek === "yaz" && c.arsivde) throw new HttpHatasi(409, "kanal-arsivde", "Arşivdeki kanala yazılamaz");
  return c;
}

export const kanalKanallari = {
  /** Görebildiğim kanallar, okunmamış sayısı ve son mesaj zamanı. */
  async kanalListe(db: Havuz, k: Kimlik, a: unknown[]) {
    const { alanId } = dogrula(z.object({ alanId: id }), a[0]);
    const { alan } = await alanKapisi(db, k, alanId, "oku");
    if (alan.tur !== "EKIP") return [];
    const r = await db.query(
      `SELECT c.id, c.ad, c.aciklama, c.ozel, c.arsivde,
              (SELECT count(*)::int FROM calisma_mesaj m WHERE m.kanal_id = c.id AND m.id > COALESCE(o.son_okunan, 0) AND m.gonderen_id <> $2) AS "okunmamis",
              (SELECT max(m.olusturma) FROM calisma_mesaj m WHERE m.kanal_id = c.id) AS "sonMesaj",
              (SELECT array_agg(u.kullanici_id) FROM calisma_kanal_uye u WHERE u.kanal_id = c.id AND c.ozel) AS "uyeler"
         FROM calisma_kanal c
         LEFT JOIN calisma_kanal_okuma o ON o.kanal_id = c.id AND o.kullanici_id = $2
        WHERE c.alan_id = $1 AND (NOT c.ozel OR EXISTS (SELECT 1 FROM calisma_kanal_uye u WHERE u.kanal_id = c.id AND u.kullanici_id = $2))
        ORDER BY c.arsivde, c.ad`, [alanId, k.kullaniciId]);
    return r.rows.map((x) => ({ ...x, id: Number(x.id), uyeler: x.ozel ? (x.uyeler ?? []).map(Number) : null }));
  },

  /** Yönetici: kanal açar / günceller / arşivler. Özel kanalın üyeleri alan üyesi olmak zorundadır. */
  async kanalKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({
      id: id.optional(), alanId: id, ad: z.string().trim().toLowerCase().min(1).max(40), aciklama: z.string().max(300).nullish(),
      ozel: z.boolean().default(false), arsivde: z.boolean().default(false), uyeler: z.array(id).max(200).default([]),
    }), a[0]);
    if (!izinVar(k, "calisma.ekipYonet")) throw new HttpHatasi(403, "yetki-yok", "Kanalı yalnız yönetici açar");
    const { alan } = await alanKapisi(db, k, g.alanId, "yonet");
    if (alan.tur !== "EKIP") throw hata422("Kanal yalnız ekip alanında olur");
    if (!/^[a-z0-9ğüşıöç][a-z0-9ğüşıöç_-]{0,39}$/.test(g.ad)) throw hata422("Kanal adı harf, rakam, - ve _ içerebilir (boşluk yok)");
    if (g.ozel) {
      const uye = new Set((await db.query<{ kullanici_id: number }>("SELECT kullanici_id FROM calisma_alani_uye WHERE alan_id = $1", [alan.id])).rows.map((r) => Number(r.kullanici_id)));
      if (g.uyeler.some((u) => !uye.has(u))) throw hata422("Özel kanalın üyeleri alanın üyesi olmalı");
      if (g.uyeler.length === 0) throw hata422("Özel kanala en az bir üye verin");
    }
    return islem(db, async (q) => {
      let kid = g.id;
      try {
        if (kid) {
          const r = await q.query("UPDATE calisma_kanal SET ad=$3, aciklama=$4, ozel=$5, arsivde=$6 WHERE id=$1 AND alan_id=$2", [kid, alan.id, g.ad, g.aciklama ?? null, g.ozel, g.arsivde]);
          if (!r.rowCount) throw yok();
        } else {
          kid = Number((await q.query<{ id: number }>("INSERT INTO calisma_kanal (alan_id, ad, aciklama, ozel, arsivde, olusturan_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [alan.id, g.ad, g.aciklama ?? null, g.ozel, g.arsivde, k.kullaniciId])).rows[0]!.id);
        }
      } catch (e) {
        if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "kanal-var", `#${g.ad} adlı kanal zaten var`);
        throw e;
      }
      await q.query("DELETE FROM calisma_kanal_uye WHERE kanal_id = $1", [kid]);
      if (g.ozel) for (const u of g.uyeler) await q.query("INSERT INTO calisma_kanal_uye (kanal_id, kullanici_id) VALUES ($1,$2)", [kid, u]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "calisma_kanal", kayitId: kid!, islem: g.id ? "GÜNCELLE" : "EKLE", yeni: { alanId: alan.id, ad: g.ad, ozel: g.ozel, arsivde: g.arsivde, uyeler: g.ozel ? g.uyeler : null }, ip });
      return { id: kid! };
    });
  },

  /** İlk yükleme (en yeni `limit` mesaj) ya da `sonra`: bu kimlikten yenileri. Okuduğum yeri işaretler. */
  async mesajListe(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ kanalId: id, sonra: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(200).default(100) }), a[0]);
    const c = await kanalKapisi(db, k, g.kanalId, "oku");
    const sql = g.sonra !== undefined
      ? `SELECT m.id, m.gonderen_id AS "gonderenId", u.ad_soyad AS gonderen, m.metin, m.olusturma FROM calisma_mesaj m JOIN kullanici u ON u.id = m.gonderen_id WHERE m.kanal_id = $1 AND m.id > $3 ORDER BY m.id LIMIT $2`
      : `SELECT * FROM (SELECT m.id, m.gonderen_id AS "gonderenId", u.ad_soyad AS gonderen, m.metin, m.olusturma FROM calisma_mesaj m JOIN kullanici u ON u.id = m.gonderen_id WHERE m.kanal_id = $1 ORDER BY m.id DESC LIMIT $2) t ORDER BY id`;
    const r = await db.query(sql, g.sonra !== undefined ? [c.id, g.limit, g.sonra] : [c.id, g.limit]);
    const mesajlar = r.rows.map((x) => ({ ...x, id: Number(x.id), gonderenId: Number(x.gonderenId) }));
    const son = mesajlar.at(-1)?.id;
    if (son) await db.query(`INSERT INTO calisma_kanal_okuma (kanal_id, kullanici_id, son_okunan) VALUES ($1,$2,$3)
                             ON CONFLICT (kanal_id, kullanici_id) DO UPDATE SET son_okunan = GREATEST(calisma_kanal_okuma.son_okunan, EXCLUDED.son_okunan)`, [c.id, k.kullaniciId, son]);
    return { kanal: { id: c.id, ad: c.ad, aciklama: c.aciklama, arsivde: c.arsivde }, mesajlar };
  },

  async mesajGonder(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ kanalId: id, metin: z.string().trim().min(1).max(4000) }), a[0]);
    const c = await kanalKapisi(db, k, g.kanalId, "yaz");
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_mesaj (kanal_id, gonderen_id, metin) VALUES ($1,$2,$3) RETURNING id", [c.id, k.kullaniciId, g.metin])).rows[0]!;
    await db.query(`INSERT INTO calisma_kanal_okuma (kanal_id, kullanici_id, son_okunan) VALUES ($1,$2,$3)
                    ON CONFLICT (kanal_id, kullanici_id) DO UPDATE SET son_okunan = GREATEST(calisma_kanal_okuma.son_okunan, EXCLUDED.son_okunan)`, [c.id, k.kullaniciId, r.id]);
    return { id: Number(r.id) };
  },
};
