/**
 * Yasal parametre değişikliği — ÇİFT ONAY.
 * parametre_seti'ne doğrudan yazılamaz (kayit:* kanalı reddeder). Bir yönetici talep açar, FARKLI bir yönetici onaylar.
 * Onayla uygulanır; kilitli aylar kayıtlı sonuçlarını gösterdiği için geriye dönük etkilenmez (yanıt, etkilenebilecek kilitli ayları bildirir).
 * KARAR: veri içeriğinin yasal doğruluğunu sunucu denetlemez; iki kişinin bakması bunun içindir.
 */
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi, firmaErisimi } from "../kimlik.js";
import type { Rota } from "../sunucu.js";

const talepSema = z.object({
  baslangic: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  firmaId: z.number().int().positive().nullable(),
  veri: z.record(z.string().max(64), z.unknown()).refine((v) => Object.keys(v).length > 0 && JSON.stringify(v).length <= 200_000, "Parametre verisi boş ya da çok büyük"),
  aciklama: z.string().trim().min(5).max(500),
}).strict();
const notSema = z.object({ not: z.string().trim().max(500).optional() }).strict();

function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}

const SUTUNLAR = "id, baslangic, firma_id, veri, aciklama, talep_eden, talep_zamani, durum, karar_veren, karar_zamani, karar_notu";

export const parametreRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/parametre-talepleri", izin: "parametre.yaz",
    async yurut(c) {
      const r = await c.db.query(`SELECT ${SUTUNLAR} FROM parametre_talebi ORDER BY id DESC LIMIT 200`);
      jsonYanit(c.yanit, 200, { talepler: r.rows });
    },
  },
  {
    yontem: "POST", desen: "/api/parametre-talepleri", izin: "parametre.yaz",
    async yurut(c) {
      const g = dogrula(talepSema, await c.govde());
      if (g.firmaId !== null && !firmaErisimi(c.kimlik!, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
      const id = await islem(c.db, async (q) => {
        if (g.firmaId !== null && !(await q.query("SELECT 1 FROM firma WHERE id = $1", [g.firmaId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
        const yeni = Number((await q.query<{ id: number }>(
          "INSERT INTO parametre_talebi (baslangic, firma_id, veri, aciklama, talep_eden) VALUES ($1,$2,$3::jsonb,$4,$5) RETURNING id",
          [g.baslangic, g.firmaId, JSON.stringify(g.veri), g.aciklama, c.kimlik!.kullaniciAdi])).rows[0]!.id);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "parametre_talebi", kayitId: yeni, olay: "PARAMETRE_TALEBI", yeni: { baslangic: g.baslangic, firmaId: g.firmaId, aciklama: g.aciklama }, ip: c.ip });
        return yeni;
      });
      jsonYanit(c.yanit, 201, { id });
    },
  },
  {
    yontem: "POST", desen: "/api/parametre-talepleri/:id/onayla", izin: "parametre.yaz",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const g = dogrula(notSema, (await c.govde()) ?? {});
      const sonuc = await islem(c.db, async (q) => {
        const t = (await q.query<{ durum: string; talep_eden: string; baslangic: string; firma_id: number | null; veri: unknown; aciklama: string }>(
          "SELECT * FROM parametre_talebi WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!t) throw new HttpHatasi(404, "bulunamadi", "Talep bulunamadı");
        if (t.durum !== "BEKLIYOR") throw new HttpHatasi(409, "talep-kapali", "Bu talep zaten karara bağlanmış");
        if (t.talep_eden === c.kimlik!.kullaniciAdi) throw new HttpHatasi(403, "kendi-talebi", "Kendi açtığınız talebi onaylayamazsınız; farklı bir yönetici onaylamalı");
        const eski = (await q.query("SELECT id, veri FROM parametre_seti WHERE baslangic = $1 AND firma_id IS NOT DISTINCT FROM $2 FOR UPDATE", [t.baslangic, t.firma_id])).rows[0];
        let setId: number;
        if (eski) {
          setId = Number(eski.id);
          await q.query("UPDATE parametre_seti SET veri = $1::jsonb, aciklama = $2 WHERE id = $3", [JSON.stringify(t.veri), t.aciklama, setId]);
        } else {
          setId = Number((await q.query<{ id: number }>("INSERT INTO parametre_seti (baslangic, firma_id, veri, aciklama) VALUES ($1,$2,$3::jsonb,$4) RETURNING id", [t.baslangic, t.firma_id, JSON.stringify(t.veri), t.aciklama])).rows[0]!.id);
        }
        await q.query("UPDATE parametre_talebi SET durum='ONAYLANDI', karar_veren=$2, karar_zamani=now(), karar_notu=$3 WHERE id=$1", [id, c.kimlik!.kullaniciAdi, g.not ?? null]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "parametre_seti", kayitId: setId, islem: eski ? "GÜNCELLE" : "EKLE", olay: "PARAMETRE_ONAYLANDI", eski: eski?.veri, yeni: t.veri, ip: c.ip });
        const kilitli = (await q.query<{ yil: number; ay: number }>(
          `SELECT DISTINCT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
            WHERE d.durum = 'KİLİTLİ' AND ($1::bigint IS NULL OR s.firma_id = $1) AND make_date(d.yil, d.ay, 1) >= to_date($2 || '-01', 'YYYY-MM-DD') ORDER BY 1, 2`, [t.firma_id, t.baslangic])).rows;
        return { parametreSetiId: setId, kilitliAylarDegismez: kilitli.map((x) => `${x.yil}-${String(x.ay).padStart(2, "0")}`) };
      });
      jsonYanit(c.yanit, 200, sonuc);
    },
  },
  {
    yontem: "POST", desen: "/api/parametre-talepleri/:id/reddet", izin: "parametre.yaz",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const g = dogrula(notSema, (await c.govde()) ?? {});
      await islem(c.db, async (q) => {
        const t = (await q.query<{ durum: string; talep_eden: string }>("SELECT durum, talep_eden FROM parametre_talebi WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!t) throw new HttpHatasi(404, "bulunamadi", "Talep bulunamadı");
        if (t.durum !== "BEKLIYOR") throw new HttpHatasi(409, "talep-kapali", "Bu talep zaten karara bağlanmış");
        // Talep eden kendi talebini geri çekebilir (IPTAL); başkası reddeder (REDDEDILDI)
        const durum = t.talep_eden === c.kimlik!.kullaniciAdi ? "IPTAL" : "REDDEDILDI";
        await q.query("UPDATE parametre_talebi SET durum=$2, karar_veren=$3, karar_zamani=now(), karar_notu=$4 WHERE id=$1", [id, durum, c.kimlik!.kullaniciAdi, g.not ?? null]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "parametre_talebi", kayitId: id, olay: durum === "IPTAL" ? "PARAMETRE_TALEBI_IPTAL" : "PARAMETRE_REDDEDILDI", ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
];
