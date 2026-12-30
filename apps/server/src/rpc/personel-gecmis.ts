/**
 * Personel geçmişi yardımcıları (ortak): `personel:*` kanalları ve `kayit:guncelle` (personel) kullanır.
 * Kurallar packages/db/src/kisi.ts `personelGuncelle` ile aynıdır: lokasyon, şube, görev/departman, ücret, çıkış değişimleri
 * otomatik `personel_gecmis` satırı yazar; kişi özlük alanları Kişi Kartı'na ve aynı kişinin diğer personel kayıtlarına yansır.
 */
import type { Istemci } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { durumSenkronize, KISI_ALANLARI } from "./kisi.js";

export const GECMIS_TURLERI = ["GİRİŞ", "LOKASYON", "ŞUBE", "GÖREV", "ÜCRET", "ÇIKIŞ", "DİĞER"] as const;
export type GecmisTuru = (typeof GECMIS_TURLERI)[number];
export const tlBicim = (kurus: number): string => `${(kurus / 100).toFixed(2).replace(".", ",")} ₺`;
const bugun = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
type Satir = Record<string, unknown>;

export async function gecmisYaz(q: Istemci, kullanici: string, ip: string | null, g: {
  personelId: number; tarih: string; tur: GecmisTuru; eski?: string | null; yeni?: string | null;
  lokasyonId?: number | null; subeId?: number | null; ucretKurus?: number | null;
  orgGorevId?: number | null; orgBirimId?: number | null;
  kaynak?: string; aciklama?: string | null;
}): Promise<number> {
  const id = Number((await q.query<{ id: number }>(
    `INSERT INTO personel_gecmis (personel_id, tarih, tur, eski_deger, yeni_deger, lokasyon_id, sube_id, ucret_kurus, org_gorev_id, org_birim_id, kaynak, aciklama, kullanici)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [g.personelId, g.tarih, g.tur, g.eski ?? null, g.yeni ?? null, g.lokasyonId ?? null, g.subeId ?? null, g.ucretKurus ?? null, g.orgGorevId ?? null, g.orgBirimId ?? null, g.kaynak ?? "ELLE", g.aciklama ?? null, kullanici])).rows[0]!.id);
  await denetimYaz(q, { kullanici, tablo: "personel_gecmis", kayitId: id, islem: "EKLE", yeni: { personel_id: g.personelId, tarih: g.tarih, tur: g.tur, org_gorev_id: g.orgGorevId ?? null, aciklama: g.aciklama ?? null }, ip });
  return id;
}

async function etiket(q: Istemci, tablo: "lokasyon" | "sube", id: unknown): Promise<string | null> {
  if (!id) return null;
  const r = (await q.query<{ kod: string; ad: string }>(`SELECT kod, ad FROM ${tablo} WHERE id = $1`, [id])).rows[0];
  return r ? r.ad : `#${String(id)}`;
}
const bos = (v: unknown): unknown => (v === undefined || v === "" ? null : v);

/**
 * Personel kartı güncellendikten sonra çağrılır (aynı işlem içinde). `degisiklik` = istemcinin gönderdiği alanlar.
 * 1) kişi alanları Kişi Kartı'na + aynı kişinin diğer kartlarına yansır; 2) değişimler geçmişe yazılır; 3) çıkış değişince kişi durumu eşitlenir.
 */
export async function personelGuncellemeSonrasi(q: Istemci, kullanici: string, ip: string | null, personelId: number, eski: Satir, yeni: Satir, degisiklik: Satir, kaynak = "ELLE", ucretGecmisi: { tarih?: string; aciklama?: string } = {}): Promise<void> {
  const kisiId = eski.kisi_id == null ? null : Number(eski.kisi_id);
  if (kisiId !== null) {
    const kisi = (await q.query<Satir>("SELECT * FROM kisi WHERE id = $1 FOR UPDATE", [kisiId])).rows[0];
    if (kisi) {
      const fark: Satir = {};
      for (const a of KISI_ALANLARI) {
        if (!(a in degisiklik) || !(a in kisi)) continue;
        if (String(bos(yeni[a]) ?? "") !== String(bos(kisi[a]) ?? "")) fark[a] = yeni[a] ?? null;
      }
      const alanlar = Object.keys(fark);
      if (alanlar.length) {
        await q.query(`UPDATE kisi SET ${alanlar.map((a, i) => `${a} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [kisiId, ...alanlar.map((a) => fark[a])]);
        await q.query(`UPDATE personel SET ${alanlar.map((a, i) => `${a} = $${i + 3}`).join(", ")}, guncelleme = now() WHERE kisi_id = $1 AND id <> $2`, [kisiId, personelId, ...alanlar.map((a) => fark[a])]);
        await denetimYaz(q, { kullanici, tablo: "kisi", kayitId: kisiId, islem: "GÜNCELLE", eski: Object.fromEntries(alanlar.map((a) => [a, kisi[a] ?? null])), yeni: fark, ip });
      }
    }
  }
  const t = bugun();
  const ayni = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null);
  if ("lokasyon_id" in degisiklik && !ayni(eski.lokasyon_id, yeni.lokasyon_id)) {
    await gecmisYaz(q, kullanici, ip, { kaynak, personelId, tarih: t, tur: "LOKASYON", eski: await etiket(q, "lokasyon", eski.lokasyon_id), yeni: await etiket(q, "lokasyon", yeni.lokasyon_id), lokasyonId: yeni.lokasyon_id ? Number(yeni.lokasyon_id) : null });
  }
  if ("sube_id" in degisiklik && Number(eski.sube_id) !== Number(yeni.sube_id)) {
    await gecmisYaz(q, kullanici, ip, { kaynak, personelId, tarih: t, tur: "ŞUBE", eski: await etiket(q, "sube", eski.sube_id), yeni: await etiket(q, "sube", yeni.sube_id), subeId: Number(yeni.sube_id) });
  }
  if (("gorev" in degisiklik || "departman" in degisiklik || "org_gorev_id" in degisiklik || "org_birim_id" in degisiklik)
    && (!ayni(eski.gorev, yeni.gorev) || !ayni(eski.departman, yeni.departman) || !ayni(eski.org_gorev_id, yeni.org_gorev_id) || !ayni(eski.org_birim_id, yeni.org_birim_id))) {
    const b = (r: Satir): string | null => [r.departman, r.gorev].filter(Boolean).join(" / ") || null;
    await gecmisYaz(q, kullanici, ip, {
      kaynak, personelId, tarih: t, tur: "GÖREV", eski: b(eski), yeni: b(yeni),
      orgGorevId: yeni.org_gorev_id ? Number(yeni.org_gorev_id) : null,
      orgBirimId: yeni.org_birim_id ? Number(yeni.org_birim_id) : null,
    });
  }
  if (("ucret_kurus" in degisiklik || "ucret_sekli" in degisiklik || "tahakkuk_sekli" in degisiklik)
    && (Number(eski.ucret_kurus) !== Number(yeni.ucret_kurus) || eski.ucret_sekli !== yeni.ucret_sekli || eski.tahakkuk_sekli !== yeni.tahakkuk_sekli)) {
    const m = (r: Satir): string => `${tlBicim(Number(r.ucret_kurus ?? 0))} (${String(r.tahakkuk_sekli)} / ${String(r.ucret_sekli)})`;
    await gecmisYaz(q, kullanici, ip, { kaynak, personelId, tarih: ucretGecmisi.tarih ?? t, tur: "ÜCRET", eski: m(eski), yeni: m(yeni), ucretKurus: Number(yeni.ucret_kurus ?? 0), aciklama: ucretGecmisi.aciklama ?? null });
  }
  if ("isten_cikis" in degisiklik && !ayni(eski.isten_cikis, yeni.isten_cikis)) {
    if (yeni.isten_cikis) {
      await gecmisYaz(q, kullanici, ip, { kaynak, personelId, tarih: String(yeni.isten_cikis), tur: "ÇIKIŞ", eski: eski.isten_cikis ? String(eski.isten_cikis) : "Aktif", yeni: `${String(yeni.isten_cikis)}${yeni.cikis_nedeni ? ` (kod ${String(yeni.cikis_nedeni)})` : ""}`, aciklama: "İşten çıkış / fesih" });
    } else {
      // Kart tek başına temizlenirse çıkış hesabı kalır ve ihbar/izin tutarı bordroya gelmeye devam eder
      if ((await q.query("SELECT 1 FROM cikis_kaydi WHERE personel_id = $1", [personelId])).rowCount) {
        throw new HttpHatasi(409, "cikis-kaydi-var", "Bu kişinin kayıtlı çıkış hesabı var; çıkış tarihini karttan silmek yerine Personel > İşten çıkış penceresindeki \"Çıkışı geri al\" düğmesini kullanın.");
      }
      await gecmisYaz(q, kullanici, ip, { kaynak, personelId, tarih: t, tur: "ÇIKIŞ", eski: String(eski.isten_cikis), yeni: "Aktif", aciklama: "Çıkış geri alındı" });
    }
    if (yeni.kisi_id) await durumSenkronize(q, kullanici, ip, Number(yeni.kisi_id));
  }
}
