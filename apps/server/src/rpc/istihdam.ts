/**
 * Yeniden işe giriş (`personel:yenidenGiris`) — packages/db/src/istihdam.ts `yenidenIseGiris` ile aynı kurallar, PostgreSQL üzerinde.
 * Kartın (çıkışı girilmiş) dönemi `istihdam_gecmisi`ne taşınır (şube, grup, ücret, ücret şekli, işe giriş devirleri dahil), kart yeni girişle açılır,
 * varsa çıkış kaydı (kıdem/ihbar) o dönemin kaydına JSON olarak saklanıp kaldırılır, çıkış ayında kartın yeni dönemi de başlıyorsa
 * o ayın kayıtlı bordro satırı önceki döneme işaretlenir (ay içi çift bordro). Tek işlem, denetim izli.
 * Sunucuda ek olarak: rol izni, firma yetkisi, kilitli aya (çıkış ayı ya da yeni giriş ayı) dokunma reddi (409 ay-kilitli),
 * Kişi Kartı durum eşitleme ve işe giriş geçmişi satırı (Excel aktarımındaki yeniden giriş de bunu kullanır).
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { durumSenkronize } from "./kisi.js";
import { gecmisYaz } from "./personel-gecmis.js";

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);

async function ayKilitliMi(q: Istemci, firmaId: number, tarih: string): Promise<boolean> {
  return (await q.query(
    `SELECT 1 FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.durum = 'KİLİTLİ'`,
    [firmaId, Number(tarih.slice(0, 4)), Number(tarih.slice(5, 7))])).rowCount! > 0;
}

interface Kart {
  firma_id: number; kisi_id: number | null; ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null; sube_id: number | null;
  grup: string | null; ucret_kurus: number | null; ucret_sekli: string | null; ise_giris_devir_kurus: number | null; ise_giris_au_devir_kurus: number | null; lokasyon_id: number | null;
}

/** İşlem içinde yeniden giriş. `ek`: Excel aktarımı gibi çağıranlar için "GİRİŞ" geçmiş satırı + kişi durumu eşitleme (kaynak etiketiyle). */
export async function yenidenIseGirisTx(q: Istemci, k: Kimlik, ip: string | null, personelId: number, yeniGiris: string, kaynak = "ELLE"): Promise<void> {
  if (!TARIH.test(yeniGiris)) throw hata422("Yeni işe giriş tarihi geçersiz");
  if (!izinVar(k, "personel.yaz") || !izinVar(k, "personel.iseGiris")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (personel.iseGiris)", { izin: "personel.iseGiris" });
  const p = (await q.query<Kart>(
    `SELECT firma_id, kisi_id, to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus,
            ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus, lokasyon_id FROM personel WHERE id = $1 FOR UPDATE`, [personelId])).rows[0];
  // başka firmaya ait kayıt ile olmayan kayıt ayırt edilemez
  if (!p || !firmaErisimi(k, Number(p.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  if (!p.isten_cikis) throw hata422("Kartta işten çıkış tarihi yok; yeniden giriş için önce çıkışı girin");
  if (yeniGiris <= p.isten_cikis) throw hata422(`Yeni giriş, çıkış tarihinden (${p.isten_cikis}) sonra olmalı`);
  for (const t of [p.isten_cikis, yeniGiris]) {
    if (await ayKilitliMi(q, Number(p.firma_id), t)) throw new HttpHatasi(409, "ay-kilitli", `${t.slice(0, 7)} bordrosu kilitli; yeniden giriş yapılamaz (önce kilidi açın).`);
  }
  // Önceki dönemlerle çakışma (masaüstü `istihdamKontrol` ile aynı; kartın yeni girişi artık yeniGiris)
  const cakisan = (await q.query<{ g: string; c: string }>(
    `SELECT to_char(ise_giris,'YYYY-MM-DD') AS g, to_char(isten_cikis,'YYYY-MM-DD') AS c FROM istihdam_gecmisi
      WHERE personel_id = $1 AND ise_giris <= $3::date AND isten_cikis >= $2::date`, [personelId, p.ise_giris, p.isten_cikis])).rows[0];
  if (cakisan) throw hata422(`Bu dönem ${cakisan.g} – ${cakisan.c} dönemiyle çakışıyor`);
  if (p.isten_cikis >= yeniGiris) throw hata422(`Önceki dönem, karttaki işe giriş tarihinden (${yeniGiris}) önce bitmeli`);

  const ck = (await q.query<{ id: number; j: Record<string, unknown> }>("SELECT id, to_jsonb(c) AS j FROM cikis_kaydi c WHERE personel_id = $1", [personelId])).rows[0];
  // Yeni dönemin işe giriş devri kartta elle girilir; eski dönemin devri taşınmaz
  await q.query(
    `UPDATE personel SET ise_giris = $2, isten_cikis = NULL, cikis_nedeni = NULL, ise_giris_devir_kurus = 0, ise_giris_au_devir_kurus = 0, guncelleme = now() WHERE id = $1`, [personelId, yeniGiris]);
  await denetimYaz(q, {
    kullanici: k.kullaniciAdi, tablo: "personel", kayitId: personelId, islem: "GÜNCELLE", ip,
    eski: { ise_giris: p.ise_giris, isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni, ise_giris_devir_kurus: p.ise_giris_devir_kurus, ise_giris_au_devir_kurus: p.ise_giris_au_devir_kurus },
    yeni: { ise_giris: yeniGiris, isten_cikis: null, cikis_nedeni: null, ise_giris_devir_kurus: 0, ise_giris_au_devir_kurus: 0 },
  });
  const gid = Number((await q.query<{ id: number }>(
    `INSERT INTO istihdam_gecmisi (personel_id, ise_giris, isten_cikis, cikis_nedeni, cikis_kaydi, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [personelId, p.ise_giris, p.isten_cikis, p.cikis_nedeni, ck ? JSON.stringify(ck.j) : null, p.sube_id, p.grup, p.ucret_kurus, p.ucret_sekli, p.ise_giris_devir_kurus, p.ise_giris_au_devir_kurus])).rows[0]!.id);
  await denetimYaz(q, {
    kullanici: k.kullaniciAdi, tablo: "istihdam_gecmisi", kayitId: gid, islem: "EKLE", ip,
    yeni: { personel_id: personelId, ise_giris: p.ise_giris, isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni, sube_id: p.sube_id, grup: p.grup, ucret_kurus: p.ucret_kurus, ucret_sekli: p.ucret_sekli },
  });
  // Çıkış ayında kartın yeni dönemi de başlıyorsa o ayın kayıtlı satırı artık önceki döneme aittir
  if (p.isten_cikis.slice(0, 7) === yeniGiris.slice(0, 7)) {
    await q.query(
      `UPDATE bordro_satiri SET istihdam_id = $1 WHERE personel_id = $2 AND istihdam_id IS NULL
         AND donem_id IN (SELECT id FROM bordro_donemi WHERE yil = $3 AND ay = $4)`,
      [gid, personelId, Number(p.isten_cikis.slice(0, 4)), Number(p.isten_cikis.slice(5, 7))]);
  }
  if (ck) {
    await q.query("DELETE FROM cikis_kaydi WHERE id = $1", [ck.id]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "cikis_kaydi", kayitId: Number(ck.id), islem: "SİL", eski: ck.j, ip });
  }
  // Kişi Kartı durumu (AKTİF) ve işe giriş geçmişi satırı
  if (p.kisi_id != null) await durumSenkronize(q, k.kullaniciAdi, ip, Number(p.kisi_id));
  await gecmisYaz(q, k.kullaniciAdi, ip, {
    personelId, tarih: yeniGiris, tur: "GİRİŞ", yeni: yeniGiris, subeId: p.sube_id == null ? null : Number(p.sube_id),
    lokasyonId: p.lokasyon_id == null ? null : Number(p.lokasyon_id), ucretKurus: p.ucret_kurus == null ? null : Number(p.ucret_kurus),
    kaynak, aciklama: kaynak === "AKTARIM" ? "Excel aktarımıyla yeniden işe giriş" : "Yeniden işe giriş",
  });
}

export const istihdamKanallari = {
  /** `personel:yenidenGiris(personelId, yeniGiris)` */
  async yenidenGiris(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    const r = z.tuple([z.number().int().positive(), z.string()]).safeParse(a);
    if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
    await islem(db, (q) => yenidenIseGirisTx(q, k, ip, r.data[0], r.data[1]));
    return null;
  },
};
