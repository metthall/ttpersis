/**
 * İzin & avans özel kanalları: `izin:liste`, `avans:liste`, `izin:yillik`, `izin:gunOner`.
 * Kayıt ekleme/silme `kayit:*` ile yapılır (kilitli ay + çakışma denetimiyle); bunlar yıllık listeler ve hak hesabıdır.
 * Yıllık izin hakkı kuralları packages/db/src/izin.ts ile aynı saf işlevleri kullanır (yillikIzinHakki, yildonumu, yasi, izinGunuOner).
 */
import type { Havuz, Sorgulayici } from "@bordro/db-pg";
import { izinGunuOner, yasi, yildonumu, yillikIzinHakki } from "@bordro/db/izin";
import { z } from "zod";
import { oncekiKartlarinIzni } from "./firma-gecisi.js";
import { DUSEN_YILLIK_TOPLU_SQL } from "./izin-avans.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";

const TARIH = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}
function bordroOku(k: Kimlik, firmaId: number, izin = "bordro.oku"): void {
  if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
}
/** firmaId null = "Tüm firmalar": kullanıcının erişebildiği bütün firmalar (hepsine erişimliyse süzgeç yok). */
function firmaKapsami(k: Kimlik, firmaId: number | null | undefined, izin: string): number[] | null {
  if (firmaId != null) { bordroOku(k, firmaId, izin); return [firmaId]; }
  if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
  return firmaSuzgeci(k);
}
const firmaYil = z.object({ firmaId: z.number().int().positive().nullish(), yil: z.number().int().min(2000).max(2100) });
const BAGLAM_SUTUN = "f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad";
const BAGLAM_JOIN = "JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id";

export const izinOzelKanallari = {
  async izinListe(db: Havuz, k: Kimlik, a: unknown[]) {
    const { firmaId, yil } = dogrula(firmaYil, { firmaId: a[0], yil: a[1] });
    const kapsam = firmaKapsami(k, firmaId, "izin.oku");
    const r = await db.query(
      `SELECT i.id, i.personel_id, i.tur, to_char(i.baslangic,'YYYY-MM-DD') AS baslangic, to_char(i.bitis,'YYYY-MM-DD') AS bitis,
              i.gun::float8 AS gun, i.aciklama, i.kullanim, to_char(i.isbasi,'YYYY-MM-DD') AS isbasi, i.odeme_donemi, i.form_no, p.ad, p.soyad, ${BAGLAM_SUTUN}
         FROM personel_izni i JOIN personel p ON p.id = i.personel_id ${BAGLAM_JOIN}
        WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) AND ((i.baslangic <= make_date($2, 12, 31) AND i.bitis >= make_date($2, 1, 1)) OR substr(i.odeme_donemi, 1, 4) = $2::int::text)
        ORDER BY coalesce(i.baslangic, (i.odeme_donemi || '-01')::date) DESC, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, [kapsam, yil]);
    return r.rows;
  },

  async avansListe(db: Havuz, k: Kimlik, a: unknown[]) {
    const { firmaId, yil } = dogrula(firmaYil, { firmaId: a[0], yil: a[1] });
    const kapsam = firmaKapsami(k, firmaId, "avans.oku");
    const tutarGorur = izinVar(k, "alan.ucret");
    const r = await db.query(
      `SELECT a.id, a.personel_id, to_char(a.tarih,'YYYY-MM-DD') AS tarih, a.tutar_kurus, a.kesinti_donemi, a.aciklama, p.ad, p.soyad, ${BAGLAM_SUTUN}
         FROM avans a JOIN personel p ON p.id = a.personel_id ${BAGLAM_JOIN}
        WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) AND substr(a.kesinti_donemi, 1, 4) = $2 ORDER BY a.kesinti_donemi DESC, a.tarih DESC, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, [kapsam, String(yil)]);
    return tutarGorur ? r.rows : r.rows.map((x) => ({ ...x, tutar_kurus: null }));
  },

  async izinYillik(db: Sorgulayici, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ firmaId: z.number().int().positive().nullish(), tarih: TARIH, personelId: z.number().int().positive().nullish() }), { firmaId: a[0], tarih: a[1], personelId: a[2] });
    const kapsam = firmaKapsami(k, g.firmaId, "izin.oku");
    const ps = (await db.query<{ id: number; ad: string; soyad: string; firma_kod: string; sube_kod: string | null; lokasyon_ad: string | null; ise_giris: string; kidem_baslangic: string | null; hizmet_tarihi: string | null; dogum_tarihi: string | null; yillik_izin_devir_gun: number; yillik_izin_devir_tarihi: string | null }>(
      `SELECT p.id, p.ad, p.soyad, to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(p.kidem_baslangic,'YYYY-MM-DD') AS kidem_baslangic, to_char(p.hizmet_tarihi,'YYYY-MM-DD') AS hizmet_tarihi,
              to_char(p.dogum_tarihi,'YYYY-MM-DD') AS dogum_tarihi, p.yillik_izin_devir_gun::float8 AS yillik_izin_devir_gun,
              to_char(p.yillik_izin_devir_tarihi,'YYYY-MM-DD') AS yillik_izin_devir_tarihi, ${BAGLAM_SUTUN}
         FROM personel p ${BAGLAM_JOIN}
        WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND ($3::bigint IS NULL OR p.id = $3)
        ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, [kapsam, g.tarih, g.personelId ?? null])).rows;
    // Kişi başına ayrı sorgu yerine tek toplu sorgu (her kişinin kendi devir tarihiyle).
    const dusenMap = new Map<number, { g: number; odenen: number }>();
    if (ps.length) {
      const d = await db.query<{ personel_id: string | number; g: number; odenen: number }>(DUSEN_YILLIK_TOPLU_SQL,
        [ps.map((p) => p.id), g.tarih, ps.map((p) => p.yillik_izin_devir_tarihi ?? "0001-01-01")]);
      for (const r of d.rows) dusenMap.set(Number(r.personel_id), { g: r.g, odenen: r.odenen });
    }
    // Önceki (kapanmış) kartlarda kullanılan izin ve ödenen günler yeni kartın bakiyesinden düşer (firma-gecisi.ts)
    const onceki = await oncekiKartlarinIzni(db, ps.map((p) => ({ id: Number(p.id), bas: p.hizmet_tarihi || p.kidem_baslangic || p.ise_giris, devirT: p.yillik_izin_devir_tarihi })), g.tarih);
    const out = [];
    for (const p of ps) {
      const bas = p.hizmet_tarihi || p.kidem_baslangic || p.ise_giris; // yıllık izin hizmet tarihinden
      const devirT = p.yillik_izin_devir_tarihi;
      let hak = 0, n = 1;
      for (; yildonumu(bas, n) <= g.tarih; n++) {
        const yd = yildonumu(bas, n);
        if (devirT && yd <= devirT) continue;
        hak += yillikIzinHakki(n, yasi(p.dogum_tarihi, yd));
      }
      const dusen = dusenMap.get(Number(p.id)) ?? { g: 0, odenen: 0 };
      const onc = onceki.get(Number(p.id));
      const kullanilan = Number(dusen.g) + (onc?.gun ?? 0);
      const devir = devirT && devirT <= g.tarih ? p.yillik_izin_devir_gun : 0;
      const sonraki = yildonumu(bas, n);
      out.push({ personelId: Number(p.id), ad: p.ad, soyad: p.soyad, firma_kod: p.firma_kod, sube_kod: p.sube_kod, lokasyon_ad: p.lokasyon_ad, baslangic: bas, kidemYili: n - 1, devirGun: devir, hakEdilen: hak, kullanilan, ...(Number(dusen.odenen) + (onc?.odenen ?? 0) ? { odenen: Number(dusen.odenen) + (onc?.odenen ?? 0) } : {}), ...(onc?.gun ? { oncekiKartGun: onc.gun } : {}), ...(onc?.belirsiz.length ? { oncekiBelirsiz: onc.belirsiz } : {}), kalan: devir + hak - kullanilan, sonrakiHakTarihi: sonraki, sonrakiHakGun: yillikIzinHakki(n, yasi(p.dogum_tarihi, sonraki)) });
    }
    return out;
  },

  izinGunOner(k: Kimlik, a: unknown[]): number {
    if (!izinVar(k, "bordro.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (bordro.oku)");
    const g = dogrula(z.object({ tur: z.string().max(20), baslangic: TARIH, bitis: TARIH }), { tur: a[0], baslangic: a[1], bitis: a[2] });
    return izinGunuOner(g.tur, g.baslangic, g.bitis);
  },
};
