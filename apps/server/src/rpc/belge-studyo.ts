/**
 * Belge Stüdyosu (`studyo:*`): görsel editörde (TipTap) şablon hazırlama. Kaynak JSON `belge_sablonu.studyo_kaynak`'ta saklanır,
 * Word şablonu (`icerik`) Python işçisinde (`belge.studyo`) bu kaynaktan üretilir; böylece Belgeler > Şablonlar, belge üretme,
 * özlük dosyası ve çalışma alanındaki "belge şablonu" içeriği aynı şablonu kullanır (ikinci bir editör yoktur).
 * Word'de hazırlanıp yüklenen şablonların kaynağı yoktur (stüdyoda açılmaz, Word'de düzenlenir).
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { islem } from "@bordro/db-pg";
import { BELGE_ALANLARI, BELGE_TURLERI } from "@bordro/db/belge-saf";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const KAYNAK_AZAMI = 1024 * 1024;
const adTemiz = (s: string) => s.replace(/[\\/:*?"<>|\r\n\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "belge";
/** Şablona girebilecek üst düzey sözlük adları (BELGE_ALANLARI'nın ilk parçası); dışındakiler uyarı olarak döner. */
const BILINEN = new Set(BELGE_ALANLARI.map((x) => x.alan.split(/[.\s/]/)[0]!).filter(Boolean));

const sayfaT = z.object({ kenarMm: z.number().min(5).max(50).optional(), yazi: z.string().max(40).optional(), boyutPt: z.number().min(7).max(24).optional() }).strict();

export const belgeStudyoKanallari = {
  /** Stüdyoda düzenlemek için şablonun kaynağını döndürür (kaynak boşsa Word şablonudur: `kaynak: null`). */
  async ac(c: Ctx, a: unknown[]) {
    const k = c.kimlik!;
    const id = dogrula(idT, a[0]);
    const r = (await c.db.query("SELECT id, firma_id, ad, tur, aciklama, studyo_kaynak FROM belge_sablonu WHERE id = $1", [id])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
    if (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    return { id: Number(r.id), firmaId: r.firma_id === null ? null : Number(r.firma_id), ad: r.ad as string, tur: r.tur as string, aciklama: r.aciklama as string | null, kaynak: r.studyo_kaynak as unknown };
  },

  /** Kaynaktan Word şablonu üretip kaydeder (id yoksa yeni şablon). Kullanılan sözlük adlarından bilinmeyenleri uyarı olarak döndürür. */
  async kaydet(c: Ctx, a: unknown[]) {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({
      id: idT.optional(), firmaId: idT.nullable(), ad: z.string().trim().min(1).max(200), tur: z.enum(BELGE_TURLERI),
      aciklama: z.string().max(1000).nullish(), kaynak: z.object({ type: z.literal("doc"), content: z.array(z.unknown()).max(5000) }).passthrough(), sayfa: sayfaT.optional(),
    }), a[0]);
    if (JSON.stringify(g.kaynak).length > KAYNAK_AZAMI) throw hata422("Belge çok büyük (en çok 1 MB)");
    if (g.firmaId !== null && !firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: g.firmaId });
    let eski: { firma_id: number | null } | undefined;
    if (g.id) {
      eski = (await c.db.query("SELECT firma_id FROM belge_sablonu WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
      if (eski.firma_id !== null && !firmaErisimi(k, Number(eski.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    }
    const klasor = await mkdtemp(join(tmpdir(), "hrstudyo-"));
    try {
      const yol = join(klasor, "sablon.docx");
      const s = await c.isci.cagir<{ degiskenler: string[]; hata: string | null }>("belge.studyo", { belge: g.kaynak, cikti: yol, sayfa: g.sayfa ?? {} }, 60_000)
        .catch((e: unknown) => { throw hata422(`Şablon üretilemedi: ${e instanceof Error ? e.message : String(e)}`); });
      if (s.hata) throw hata422(`Şablonda yazım hatası: ${s.hata}`);
      const icerik = await readFile(yol);
      const dosyaAdi = `${adTemiz(g.ad)}.docx`;
      const id = await islem(c.db, async (q) => {
        if (g.id) {
          await q.query("UPDATE belge_sablonu SET firma_id=$2, ad=$3, tur=$4, aciklama=$5, dosya_adi=$6, icerik=$7, studyo_kaynak=$8::jsonb, guncelleme=now() WHERE id=$1",
            [g.id, g.firmaId, g.ad, g.tur, g.aciklama ?? null, dosyaAdi, icerik, JSON.stringify(g.kaynak)]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: g.id, islem: "GÜNCELLE", olay: "STUDYO_KAYDEDILDI", yeni: { ad: g.ad, tur: g.tur, boyut: icerik.length }, ip: c.ip });
          return g.id;
        }
        const yeniId = Number((await q.query<{ id: number }>(
          "INSERT INTO belge_sablonu (firma_id, ad, tur, dosya_adi, icerik, aciklama, studyo_kaynak) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id",
          [g.firmaId, g.ad, g.tur, dosyaAdi, icerik, g.aciklama ?? null, JSON.stringify(g.kaynak)])).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: yeniId, islem: "EKLE", olay: "STUDYO_KAYDEDILDI", yeni: { ad: g.ad, tur: g.tur, boyut: icerik.length }, ip: c.ip });
        return yeniId;
      });
      return { id, degiskenler: s.degiskenler, bilinmeyen: s.degiskenler.filter((d) => !BILINEN.has(d)) };
    } finally { await rm(klasor, { recursive: true, force: true }); }
  },
};
