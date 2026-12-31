/**
 * Persis AI şablon yönetimi uçları (`/api/ai/sablonlar`).
 * Okuma `ai.kullan`, oluşturma/güncelleme/silme/varsayılan/stil çözme `ai.yonet` izni ister.
 */
import { islem } from "@bordro/db-pg";
import { z } from "zod";
import {
  SABLON_MAKS_BOYUT,
  sablonGirdiSema,
  sablonlariListele,
  zipImzaGecerliMi,
} from "../ai/sablon.js";
import { PythonHatasi } from "../cikti/isci.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi } from "../kimlik.js";
import { govdeOku } from "./yukleme.js";
import type { Ctx, Rota } from "../sunucu.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);

function dosyaDogrula(base64: string, bicim: string): Buffer {
  let buf: Buffer;
  try {
    buf = Buffer.from(base64, "base64");
  } catch {
    throw hata422("Şablon dosyası çözümlenemedi.");
  }
  if (!buf.length || buf.length > SABLON_MAKS_BOYUT) {
    throw hata422("Şablon dosyası boş veya 10 MB sınırını aşıyor.");
  }
  if ((bicim === "xlsx" || bicim === "docx" || bicim === "pptx") && !zipImzaGecerliMi(buf)) {
    throw hata422("Geçersiz Office dosyası (.xlsx / .docx / .pptx olmalıdır).");
  }
  return buf;
}

const guncelleSema = sablonGirdiSema.partial().extend({
  dosyaSil: z.boolean().optional(),
});

async function kaydetYeni(c: Ctx): Promise<void> {
  const r = sablonGirdiSema.safeParse(await c.govde());
  if (!r.success) throw hata422(r.error.issues[0]?.message ?? "Geçersiz şablon verisi");
  const g = r.data;
  if (g.firmaId !== null) c.firmaKontrol(g.firmaId);

  const dosyaBuf = g.dosyaBase64 ? dosyaDogrula(g.dosyaBase64, g.bicim) : null;
  const dosyaAdi = dosyaBuf ? (g.dosyaAdi?.trim().slice(0, 200) || `iskelet.${g.bicim}`) : null;

  const id = await islem(c.db, async (q) => {
    if (g.varsayilan) {
      await q.query("UPDATE ai_sablon SET varsayilan = FALSE WHERE bicim = $1 AND varsayilan = TRUE", [g.bicim]);
    }
    try {
      const s = await q.query<{ id: string }>(
        `INSERT INTO ai_sablon (kod, ad, aciklama, bicim, yontem, tablo_tipi, tema, firma_id, marka_kullan, ayar, dosya, dosya_adi, varsayilan, olusturan)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14)
         RETURNING id`,
        [
          g.kod, g.ad, g.aciklama, g.bicim, g.yontem, g.tabloTipi, g.tema,
          g.firmaId, g.markaKullan, JSON.stringify(g.ayar), dosyaBuf, dosyaAdi,
          g.varsayilan, c.kimlik!.kullaniciAdi,
        ],
      );
      const yeniId = Number(s.rows[0]!.id);
      await denetimYaz(q, {
        kullanici: c.kimlik!.kullaniciAdi,
        tablo: "ai_sablon",
        kayitId: yeniId,
        islem: "EKLE",
        yeni: { kod: g.kod, ad: g.ad, bicim: g.bicim, yontem: g.yontem, tabloTipi: g.tabloTipi, tema: g.tema, varsayilan: g.varsayilan, dosyaBoyut: dosyaBuf?.length ?? 0 },
        ip: c.ip,
      });
      return yeniId;
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "cakisma", `“${g.kod}” kodlu bir şablon zaten var.`);
      throw e;
    }
  });

  jsonYanit(c.yanit, 201, { id });
}

async function guncelle(c: Ctx): Promise<void> {
  const id = sayiParam(c.params.id);
  const r = guncelleSema.safeParse(await c.govde());
  if (!r.success) throw hata422(r.error.issues[0]?.message ?? "Geçersiz şablon verisi");
  const g = r.data;
  if (g.firmaId !== undefined && g.firmaId !== null) c.firmaKontrol(g.firmaId);

  await islem(c.db, async (q) => {
    const mevcut = (await q.query<{ bicim: string; kod: string; ad: string; aciklama: string; yontem: string; tablo_tipi: string; tema: string; firma_id: number | null; marka_kullan: boolean; ayar: Record<string, unknown>; dosya_adi: string | null; varsayilan: boolean }>(
      "SELECT bicim, kod, ad, aciklama, yontem, tablo_tipi, tema, firma_id, marka_kullan, ayar, dosya_adi, varsayilan FROM ai_sablon WHERE id = $1 FOR UPDATE",
      [id],
    )).rows[0];
    if (!mevcut) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");

    const bicim = g.bicim ?? mevcut.bicim;
    const varsayilan = g.varsayilan ?? mevcut.varsayilan;
    if (varsayilan) {
      await q.query("UPDATE ai_sablon SET varsayilan = FALSE WHERE bicim = $1 AND id <> $2 AND varsayilan = TRUE", [bicim, id]);
    }

    const yeniDosya = g.dosyaBase64 ? dosyaDogrula(g.dosyaBase64, bicim) : undefined;
    const yeniDosyaAdi = yeniDosya ? (g.dosyaAdi?.trim().slice(0, 200) || `iskelet.${bicim}`) : undefined;

    try {
      await q.query(
        `UPDATE ai_sablon
            SET kod = $2, ad = $3, aciklama = $4, bicim = $5, yontem = $6, tablo_tipi = $7, tema = $8,
                firma_id = $9, marka_kullan = $10, ayar = $11::jsonb, varsayilan = $12,
                dosya = CASE WHEN $13::boolean THEN NULL WHEN $14::bytea IS NOT NULL THEN $14::bytea ELSE dosya END,
                dosya_adi = CASE WHEN $13::boolean THEN NULL WHEN $15::text IS NOT NULL THEN $15::text ELSE dosya_adi END,
                guncelleme = now()
          WHERE id = $1`,
        [
          id,
          g.kod ?? mevcut.kod,
          g.ad ?? mevcut.ad,
          g.aciklama ?? mevcut.aciklama,
          bicim,
          g.yontem ?? mevcut.yontem,
          g.tabloTipi ?? mevcut.tablo_tipi,
          g.tema ?? mevcut.tema,
          g.firmaId !== undefined ? g.firmaId : mevcut.firma_id,
          g.markaKullan ?? mevcut.marka_kullan,
          JSON.stringify(g.ayar ?? mevcut.ayar ?? {}),
          varsayilan,
          Boolean(g.dosyaSil),
          yeniDosya ?? null,
          yeniDosyaAdi ?? null,
        ],
      );
      await denetimYaz(q, {
        kullanici: c.kimlik!.kullaniciAdi,
        tablo: "ai_sablon",
        kayitId: id,
        islem: "GÜNCELLE",
        eski: { kod: mevcut.kod, ad: mevcut.ad, bicim: mevcut.bicim, varsayilan: mevcut.varsayilan },
        yeni: { kod: g.kod ?? mevcut.kod, ad: g.ad ?? mevcut.ad, bicim, varsayilan, dosyaDegisti: Boolean(yeniDosya || g.dosyaSil) },
        ip: c.ip,
      });
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "cakisma", "Bu kod başka bir şablonda kullanılıyor.");
      throw e;
    }
  });

  jsonYanit(c.yanit, 200, { tamam: true });
}

export const aiSablonRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/ai/sablonlar", izin: "ai.kullan",
    async yurut(c) {
      jsonYanit(c.yanit, 200, { liste: await sablonlariListele(c.db) });
    },
  },
  { yontem: "POST", desen: "/api/ai/sablonlar", izin: "ai.yonet", yurut: kaydetYeni },
  { yontem: "PUT", desen: "/api/ai/sablonlar/:id", izin: "ai.yonet", yurut: guncelle },
  {
    yontem: "DELETE", desen: "/api/ai/sablonlar/:id", izin: "ai.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      await islem(c.db, async (q) => {
        const silinen = (await q.query<{ kod: string; ad: string; bicim: string }>("DELETE FROM ai_sablon WHERE id = $1 RETURNING kod, ad, bicim", [id])).rows[0];
        if (!silinen) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_sablon", kayitId: id, islem: "SİL", eski: silinen, ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "POST", desen: "/api/ai/sablonlar/:id/varsayilan", izin: "ai.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const govde = z.object({ aktif: z.boolean().default(true) }).safeParse(await c.govde().catch(() => ({})));
      const aktif = govde.success ? govde.data.aktif : true;
      await islem(c.db, async (q) => {
        const s = (await q.query<{ bicim: string; ad: string }>("SELECT bicim, ad FROM ai_sablon WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!s) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
        if (aktif) await q.query("UPDATE ai_sablon SET varsayilan = FALSE WHERE bicim = $1 AND id <> $2 AND varsayilan = TRUE", [s.bicim, id]);
        await q.query("UPDATE ai_sablon SET varsayilan = $2, guncelleme = now() WHERE id = $1", [id, aktif]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ai_sablon", kayitId: id, islem: "GÜNCELLE", yeni: { varsayilan: aktif, bicim: s.bicim, ad: s.ad }, ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    // Örnek .xlsx veya .docx dosyasından tasarım DNA'sı çıkarır (dosyayı kaydetmez).
    yontem: "POST", desen: "/api/ai/sablonlar/cozumle", izin: "ai.yonet",
    async yurut(c) {
      const hamBaslik = String(c.istek.headers["x-dosya-adi"] ?? "ornek.xlsx");
      let dosyaAdi = hamBaslik;
      try { dosyaAdi = decodeURIComponent(hamBaslik); } catch { /* olduğu gibi */ }
      const alt = dosyaAdi.toLowerCase();
      const uzanti = alt.endsWith(".docx") ? ".docx" : alt.endsWith(".xlsx") ? ".xlsx" : "";
      if (!uzanti) throw hata422("Stil öğrenme yalnız .xlsx ve .docx dosyalarını destekler.");
      const icerik = await govdeOku(c, SABLON_MAKS_BOYUT);
      if (!zipImzaGecerliMi(icerik)) throw hata422("Geçersiz Office dosyası.");
      try {
        const sonuc = await c.isci.cagir<Record<string, unknown>>(
          "ofis.sablon_cozumle",
          { icerikBase64: icerik.toString("base64"), uzanti },
          45_000,
        );
        jsonYanit(c.yanit, 200, { dosyaAdi: dosyaAdi.slice(0, 200), uzanti, ...sonuc });
      } catch (e) {
        if (e instanceof PythonHatasi) throw hata422(e.message.replace(/^\w+:\s*/, "").slice(0, 300));
        throw e;
      }
    },
  },
];
