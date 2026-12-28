/**
 * Personel özel kanalları: `personel:iseGiris`, `personel:nakil`, `personel:gecmis`, `personel:gecmisEkle`, `personel:gecmisSil`.
 * Kurallar packages/db/src/kisi.ts ile aynıdır (TC ile Kişi Kartı bul/oluştur, kara liste onayı, aynı şubede çift aktif istihdam yok,
 * işe giriş geçmişi, kişi durumu senkronu, nakilde eski kartı kapatıp yenisini açma).
 * Sunucuda ek olarak: rol izni, firma yetkisi, alan izinleri (TC/ücret/IBAN), şube ve lokasyonun AYNI firmaya ait olması, denetim izi.
 * AÇIK: `kayit:guncelle` ile personel kartı değişince otomatik geçmiş satırı yazımı (masaüstündeki `personelGuncelle`) henüz yok;
 *       geçmiş yalnız işe giriş, nakil, çıkış ve `personel:gecmisEkle` ile yazılır.
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { kayitEkleTx } from "./kayit.js";
import { gecmisYaz, tlBicim } from "./personel-gecmis.js";
import { KISI_ALANLARI, durumSenkronize, kisiKaydetTx, tcGecerli, tcTemizle } from "./kisi.js";

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const GECMIS_TURLERI = ["GİRİŞ", "LOKASYON", "ŞUBE", "GÖREV", "ÜCRET", "ÇIKIŞ", "DİĞER"] as const;
const tekil = z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()]);

function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}
const yetki = (k: Kimlik, izin: string): void => { if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`); };
const firmaYetki = (k: Kimlik, firmaId: number): void => { if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId }); };
const yerelTarih = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function subeKontrol(q: Istemci, subeId: number, firmaId: number): Promise<{ kod: string; ad: string }> {
  const s = (await q.query<{ firma_id: number; kod: string; ad: string }>("SELECT firma_id, kod, ad FROM sube WHERE id = $1", [subeId])).rows[0];
  if (!s || Number(s.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen şube bu firmaya ait değil");
  return s;
}
async function lokasyonKontrol(q: Istemci, lokasyonId: number, firmaId: number): Promise<void> {
  const l = (await q.query<{ firma_id: number }>("SELECT firma_id FROM lokasyon WHERE id = $1", [lokasyonId])).rows[0];
  if (!l || Number(l.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen lokasyon bulunamadı");
}
async function personelFirmasi(q: Istemci | Havuz, personelId: number, k: Kimlik): Promise<{ firma_id: number; kisi_id: number | null }> {
  const p = (await q.query<{ firma_id: number; kisi_id: number | null }>("SELECT firma_id, kisi_id FROM personel WHERE id = $1", [personelId])).rows[0];
  // başka firmaya ait kayıt ile olmayan kayıt ayırt edilemez
  if (!p || !firmaErisimi(k, Number(p.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  return p;
}
const iseGirisSema = z.object({
  firmaId: z.number().int().positive(),
  kisiId: z.number().int().positive().nullish(),
  kisi: z.record(z.string().max(64), tekil),
  personel: z.record(z.string().max(64), tekil),
  karaListeOnay: z.boolean().optional(),
  karaListedenCikar: z.boolean().optional(),
}).strict();
type IseGirisGirdi = z.infer<typeof iseGirisSema>;

/** İşlem içinde işe giriş (personel:nakil de kullanır). `izinliKolonlar`: nakilde kart alanları sunucudan geldiği için alan izni baştan denetlenir. */
async function iseGirisTx(db: Havuz, q: Istemci, k: Kimlik, ip: string | null, girdi: IseGirisGirdi): Promise<{ personelId: number; kisiId: number }> {
  yetki(k, "personel.yaz");
  firmaYetki(k, girdi.firmaId);
  yetki(k, "alan.tc.degistir");
  const subeId = Number(girdi.personel.sube_id);
  if (!Number.isSafeInteger(subeId)) throw new HttpHatasi(422, "gecersiz-girdi", "Şube seçin");
  const sube = await subeKontrol(q, subeId, girdi.firmaId);
  const lokasyonId = girdi.personel.lokasyon_id ? Number(girdi.personel.lokasyon_id) : null;
  if (lokasyonId !== null) await lokasyonKontrol(q, lokasyonId, girdi.firmaId);
  const iseGiris = String(girdi.personel.ise_giris ?? "");
  if (!TARIH.test(iseGiris)) throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli işe giriş tarihi girin");
  const tc = tcTemizle(girdi.kisi.tc_kimlik_no ?? girdi.personel.tc_kimlik_no);
  if (!tc || !tcGecerli(tc)) throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli bir 11 haneli TC kimlik no girin");

  const mevcut = (await q.query<Record<string, unknown>>(
    girdi.kisiId ? "SELECT * FROM kisi WHERE id = $1 FOR UPDATE" : "SELECT * FROM kisi WHERE tc_kimlik_no = $1 FOR UPDATE", [girdi.kisiId ?? tc])).rows[0];
  if (girdi.kisiId && !mevcut) throw new HttpHatasi(404, "bulunamadi", "Kişi kartı bulunamadı");
  if (mevcut && mevcut.durum === "KARA_LİSTE" && !girdi.karaListeOnay && !girdi.karaListedenCikar) {
    throw new HttpHatasi(409, "kara-liste", "Bu kişi KARA LİSTE'de; işe alım için kara liste onayı gerekli.");
  }
  if (mevcut) {
    const aktif = (await q.query("SELECT 1 FROM personel WHERE firma_id = $1 AND sube_id = $2 AND kisi_id = $3 AND isten_cikis IS NULL", [girdi.firmaId, subeId, mevcut.id])).rowCount;
    if (aktif) throw new HttpHatasi(409, "zaten-aktif", "Bu kişi bu şubede zaten aktif çalışıyor.");
  }
  const kisiVeri: Record<string, string | number | boolean | null> = {
    ...girdi.kisi,
    tc_kimlik_no: tc,
    ad: String(girdi.kisi.ad ?? girdi.personel.ad ?? mevcut?.ad ?? "").trim(),
    soyad: String(girdi.kisi.soyad ?? girdi.personel.soyad ?? mevcut?.soyad ?? "").trim(),
  };
  if (mevcut?.durum === "KARA_LİSTE") {
    if (girdi.karaListedenCikar) { kisiVeri.durum = "PASİF"; kisiVeri.kara_liste_nedeni = null; } else kisiVeri.durum = "KARA_LİSTE";
  }
  const kisiId = await kisiKaydetTx(q, k, ip, kisiVeri, mevcut ? Number(mevcut.id) : undefined);
  const kisi = (await q.query<Record<string, unknown>>("SELECT * FROM kisi WHERE id = $1", [kisiId])).rows[0]!;

  // Personel kaydı: kullanıcının verdiği alanlar kayit:ekle doğrulamalarından geçer; kişi kartından türeyen alanlar sunucudan yazılır.
  const kullaniciAlanlari: Record<string, unknown> = { ...girdi.personel };
  for (const a of KISI_ALANLARI) delete kullaniciAlanlari[a];
  Object.assign(kullaniciAlanlari, {
    firma_id: girdi.firmaId, kisi_id: kisiId, ad: String(kisi.ad), soyad: String(kisi.soyad),
    bordro_no: String(girdi.personel.bordro_no ?? "").trim() || null,
  });
  const personelId = await kayitEkleTx(db, q, k, "personel", kullaniciAlanlari, ip);
  const alanlar = KISI_ALANLARI.filter((a) => a !== "ad" && a !== "soyad");
  const sicil = (kisi.sicil_no as string | null) ?? (String(girdi.personel.sicil_no ?? "").trim() || null);
  await q.query(
    `UPDATE personel SET ${alanlar.map((a, i) => `${a} = $${i + 1}`).join(", ")} WHERE id = $${alanlar.length + 1}`,
    [...alanlar.map((a) => (a === "sicil_no" ? sicil : kisi[a] ?? null)), personelId]);
  await gecmisYaz(q, k.kullaniciAdi, ip, {
    personelId, tarih: iseGiris, tur: "GİRİŞ", yeni: sube.ad, lokasyonId, subeId,
    ucretKurus: Number(girdi.personel.ucret_kurus ?? 0),
    orgGorevId: girdi.personel.org_gorev_id ? Number(girdi.personel.org_gorev_id) : null,
    orgBirimId: girdi.personel.org_birim_id ? Number(girdi.personel.org_birim_id) : null,
    aciklama: "İşe giriş kaydı",
  });
  await durumSenkronize(q, k.kullaniciAdi, ip, kisiId);
  return { personelId, kisiId };
}

const nakilSema = z.object({
  cikisTarihi: z.string().regex(TARIH), girisTarihi: z.string().regex(TARIH), subeId: z.number().int().positive(),
  lokasyonId: z.number().int().positive().nullish(), cikisNedeni: z.string().max(10).nullish(),
}).strict();
const gecmisGirdiSema = z.object({
  tarih: z.string().regex(TARIH), tur: z.enum(GECMIS_TURLERI),
  eski_deger: z.string().max(500).nullish(), yeni_deger: z.string().max(500).nullish(),
  lokasyon_id: z.number().int().positive().nullish(), sube_id: z.number().int().positive().nullish(),
  ucret_kurus: z.number().int().min(0).max(1e13).nullish(),
  org_gorev_id: z.number().int().positive().nullish(), org_birim_id: z.number().int().positive().nullish(),
  aciklama: z.string().max(1000).nullish(), kartiGuncelle: z.boolean().optional(),
}).strict();

export const personelOzelKanallari = {
  async iseGiris(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const girdi = dogrula(iseGirisSema, a[0]);
    return islem(db, (q) => iseGirisTx(db, q, k, ip, girdi));
  },

  async nakil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const personelId = dogrula(z.number().int().positive(), a[0]);
    const g = dogrula(nakilSema, a[1]);
    if (g.girisTarihi < g.cikisTarihi) throw new HttpHatasi(422, "gecersiz-girdi", "Yeni giriş tarihi çıkış tarihinden önce olamaz");
    yetki(k, "personel.yaz");
    // kart alanları yeni karta taşındığı için ücret ve IBAN alanlarını da görebilen/yazabilen kullanıcı gerekir
    yetki(k, "alan.tc.degistir"); yetki(k, "alan.ucret.degistir"); yetki(k, "alan.iban.degistir");
    return islem(db, async (q) => {
      const p = await personelFirmasi(q, personelId, k);
      const eski = (await q.query<Record<string, unknown>>("SELECT * FROM personel WHERE id = $1 FOR UPDATE", [personelId])).rows[0]!;
      if (eski.isten_cikis) throw new HttpHatasi(409, "kart-kapali", "Bu kart zaten kapalı");
      if (!eski.kisi_id) throw new HttpHatasi(422, "gecersiz-girdi", "Nakil için personelin Kişi Kartı bağlı olmalı");
      if (Number(eski.sube_id) === g.subeId) throw new HttpHatasi(422, "gecersiz-girdi", "Nakil için farklı bir SGK işyeri (şube) seçin");
      const haric = new Set(["id", "bordro_no", "sube_id", "lokasyon_id", "ise_giris", "isten_cikis", "cikis_nedeni", "olusturma", "guncelleme", "kisi_id", "firma_id", "kidem_baslangic", "surum"]);
      const tasinan: Record<string, string | number | boolean | null> = {};
      for (const [c, v] of Object.entries(eski)) {
        if (haric.has(c)) continue;
        tasinan[c] = v instanceof Date ? yerelTarih(v) : v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : JSON.stringify(v);
      }
      tasinan.sube_id = g.subeId;
      tasinan.lokasyon_id = g.lokasyonId === undefined ? (eski.lokasyon_id === null ? null : Number(eski.lokasyon_id)) : g.lokasyonId;
      tasinan.ise_giris = g.girisTarihi;
      const kb = eski.kidem_baslangic ?? eski.ise_giris;
      tasinan.kidem_baslangic = kb instanceof Date ? yerelTarih(kb) : (kb as string | null);
      // eski kartı kapat (+ çıkış geçmişi, kişi durumu)
      const nedeni = g.cikisNedeni ?? "NAKİL";
      await q.query("UPDATE personel SET isten_cikis = $2, cikis_nedeni = $3, guncelleme = now() WHERE id = $1", [personelId, g.cikisTarihi, nedeni]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: personelId, islem: "GÜNCELLE", eski: { isten_cikis: null }, yeni: { isten_cikis: g.cikisTarihi, cikis_nedeni: nedeni }, ip });
      await gecmisYaz(q, k.kullaniciAdi, ip, { personelId, tarih: g.cikisTarihi, tur: "ÇIKIŞ", eski: "Aktif", yeni: `${g.cikisTarihi} (kod ${nedeni})`, aciklama: "İşten çıkış / fesih" });
      await durumSenkronize(q, k.kullaniciAdi, ip, Number(eski.kisi_id));
      const yeni = await iseGirisTx(db, q, k, ip, {
        firmaId: Number(p.firma_id), kisiId: Number(eski.kisi_id),
        kisi: { tc_kimlik_no: String(eski.tc_kimlik_no ?? ""), ad: String(eski.ad), soyad: String(eski.soyad) },
        personel: tasinan,
      });
      return { personelId: yeni.personelId };
    });
  },

  async gecmis(db: Havuz, k: Kimlik, a: unknown[]) {
    yetki(k, "personel.oku");
    const personelId = dogrula(z.number().int().positive(), a[0]);
    await personelFirmasi(db, personelId, k);
    const r = await db.query(
      `SELECT g.id, g.personel_id, to_char(g.tarih,'YYYY-MM-DD') AS tarih, g.tur, g.eski_deger, g.yeni_deger, g.lokasyon_id, g.sube_id, g.ucret_kurus,
              g.org_gorev_id, g.org_birim_id, og.kod AS org_gorev_kod, og.ad AS org_gorev_ad, ob.ad AS org_birim_ad,
              g.kaynak, g.aciklama, g.kullanici, g.zaman,
              CASE WHEN l.id IS NOT NULL THEN l.ad ELSE NULL END AS lokasyon_ad,
              CASE WHEN s.id IS NOT NULL THEN s.ad ELSE NULL END AS sube_ad
         FROM personel_gecmis g
         LEFT JOIN lokasyon l ON l.id = g.lokasyon_id
         LEFT JOIN sube s ON s.id = g.sube_id
         LEFT JOIN org_gorev og ON og.id = g.org_gorev_id
         LEFT JOIN org_birim ob ON ob.id = g.org_birim_id
        WHERE g.personel_id = $1 ORDER BY g.tarih DESC, g.id DESC`, [personelId]);
    const ucretGorur = izinVar(k, "alan.ucret");
    return r.rows.map((x) => ({
      ...x, zaman: x.zaman instanceof Date ? x.zaman.toISOString() : x.zaman,
      ucret_kurus: ucretGorur ? x.ucret_kurus : null,
      // ücret metni (eski/yeni değer) ücret iznine bağlıdır
      eski_deger: !ucretGorur && x.tur === "ÜCRET" ? null : x.eski_deger,
      yeni_deger: !ucretGorur && x.tur === "ÜCRET" ? null : x.yeni_deger,
    }));
  },

  async gecmisEkle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    yetki(k, "personel.yaz");
    const personelId = dogrula(z.number().int().positive(), a[0]);
    const g = dogrula(gecmisGirdiSema, a[1]);
    if (g.ucret_kurus != null || g.tur === "ÜCRET") yetki(k, "alan.ucret.degistir");
    return islem(db, async (q) => {
      const pf = await personelFirmasi(q, personelId, k);
      const p = (await q.query<Record<string, unknown>>("SELECT * FROM personel WHERE id = $1 FOR UPDATE", [personelId])).rows[0]!;
      const etiket = async (tablo: "lokasyon" | "sube", id: unknown): Promise<string | null> => {
        if (!id) return null;
        const r = (await q.query<{ kod: string; ad: string }>(`SELECT kod, ad FROM ${tablo} WHERE id = $1`, [id])).rows[0];
        return r ? r.ad : `#${String(id)}`;
      };
      if (g.lokasyon_id) await lokasyonKontrol(q, g.lokasyon_id, Number(pf.firma_id));
      if (g.sube_id) await subeKontrol(q, g.sube_id, Number(pf.firma_id));
      let eskiDeger = g.eski_deger ?? null, yeniDeger = g.yeni_deger ?? null;
      let orgGorev: { id: number; birim_id: number; ad: string; firma_id: number | null; departman_ad: string | null } | null = null;
      let orgBirimId: number | null = g.org_birim_id ?? null;
      if (g.tur === "GÖREV" && g.org_gorev_id) {
        const og = (await q.query<{ id: number; birim_id: number; ad: string; firma_id: number | null; birim_tip: string; birim_ad: string; ust_ad: string | null }>(
          `SELECT og.id, og.birim_id, og.ad, og.firma_id, ob.tip AS birim_tip, ob.ad AS birim_ad, ust.ad AS ust_ad
             FROM org_gorev og
             JOIN org_birim ob ON ob.id = og.birim_id
             LEFT JOIN org_birim ust ON ust.id = ob.ust_id
            WHERE og.id = $1`, [g.org_gorev_id])).rows[0];
        if (!og || (og.firma_id !== null && Number(og.firma_id) !== Number(pf.firma_id))) {
          throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen organizasyon görevi bu firmaya ait değil veya bulunamadı");
        }
        orgGorev = {
          id: Number(og.id), birim_id: Number(og.birim_id), ad: og.ad, firma_id: og.firma_id === null ? null : Number(og.firma_id),
          departman_ad: og.birim_tip === "DEPARTMAN" ? og.birim_ad : (og.ust_ad ?? og.birim_ad),
        };
        orgBirimId = g.org_birim_id ?? orgGorev.birim_id;
        eskiDeger ??= (p.gorev as string | null) ?? null;
        yeniDeger ??= orgGorev.ad;
      }
      if (g.tur === "LOKASYON" && g.lokasyon_id) { eskiDeger ??= await etiket("lokasyon", p.lokasyon_id); yeniDeger ??= await etiket("lokasyon", g.lokasyon_id); }
      else if (g.tur === "ŞUBE" && g.sube_id) { eskiDeger ??= await etiket("sube", p.sube_id); yeniDeger ??= await etiket("sube", g.sube_id); }
      else if (g.tur === "ÜCRET" && g.ucret_kurus != null) { eskiDeger ??= tlBicim(Number(p.ucret_kurus ?? 0)); yeniDeger ??= tlBicim(g.ucret_kurus); }
      const id = await gecmisYaz(q, k.kullaniciAdi, ip, {
        personelId, tarih: g.tarih, tur: g.tur, eski: eskiDeger, yeni: yeniDeger, lokasyonId: g.lokasyon_id ?? null, subeId: g.sube_id ?? null,
        ucretKurus: g.ucret_kurus ?? null, orgGorevId: g.tur === "GÖREV" ? (g.org_gorev_id ?? null) : null,
        orgBirimId: g.tur === "GÖREV" ? orgBirimId : null, aciklama: g.aciklama?.trim() || null,
      });
      if (g.kartiGuncelle) {
        const guncel: Record<string, unknown> = {};
        if (g.lokasyon_id !== undefined && g.tur === "LOKASYON") guncel.lokasyon_id = g.lokasyon_id;
        if (g.sube_id !== undefined && g.tur === "ŞUBE") guncel.sube_id = g.sube_id;
        if (g.ucret_kurus != null && g.tur === "ÜCRET") guncel.ucret_kurus = g.ucret_kurus;
        if (g.tur === "GÖREV") {
          if (g.org_gorev_id !== undefined) {
            guncel.org_gorev_id = g.org_gorev_id;
            guncel.org_birim_id = orgBirimId;
            if (orgGorev?.ad || yeniDeger) guncel.gorev = orgGorev?.ad ?? yeniDeger;
            if (orgGorev?.departman_ad) guncel.departman = orgGorev.departman_ad;
          } else if (yeniDeger) {
            guncel.gorev = yeniDeger;
          }
        }
        const kol = Object.keys(guncel);
        if (kol.length) {
          await q.query(`UPDATE personel SET ${kol.map((c, i) => `${c} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [personelId, ...kol.map((c) => guncel[c])]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: personelId, islem: "GÜNCELLE", eski: Object.fromEntries(kol.map((c) => [c, p[c] ?? null])), yeni: guncel, ip });
        }
      }
      return id;
    });
  },

  async gecmisSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    yetki(k, "personel.yaz");
    const id = dogrula(z.number().int().positive(), a[0]);
    await islem(db, async (q) => {
      const eski = (await q.query<Record<string, unknown>>("SELECT * FROM personel_gecmis WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı"); // masaüstünde sessizce biter; sunucuda varlık sızmaması için 404
      await personelFirmasi(q, Number(eski.personel_id), k);
      await q.query("DELETE FROM personel_gecmis WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_gecmis", kayitId: id, islem: "SİL", eski, ip });
    });
  },
};
