/**
 * SGK iş göremezlik raporları (`sgkrapor:*`): Veri Kaynakları'nda hedefi "sgk_rapor" olan klasörlerden okunan raporlar (kaynak/sgk-rapor.ts).
 * Görünüm salt okunurdur; yazan tek kanal `izneAktar`: kullanıcının seçip onayladığı raporlar İzin & Avans'a RAPOR izni olarak eklenir
 * (otomatik aktarım yok; puantaja ve bordroya doğrudan yazılmaz).
 * Görme: `sgkrapor.oku` + `alan.tc`. Firma kapsamı: raporun TC'si yetkili olunan firmalardan birinde kayıtlı personelse görünür;
 * personel kartı bulunamayan (eşleşmeyen) raporu yalnız tüm firmalara yetkili kullanıcı görür.
 */
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { kilitSahibiMi, donemEtiketi } from "../rotalar/kilit.js";
import { izinGunuOner } from "@bordro/db/izin";
import { etkilenenAylar, kilitliAy } from "./izin-avans.js";
import { kayitKanallari } from "./kayit.js";
import { kaynakCek } from "../kaynak/motor.js";
import { HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";

const ENCOK_SATIR = 2000;
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const suzgec = z.object({ bas: tarih.nullish(), bit: tarih.nullish(), tc: z.string().regex(/^\d{1,11}$/).nullish(), firmaId: z.number().int().positive().nullish(), eslesmeyen: z.boolean().nullish() }).strict();
const gerekli = (k: Kimlik, ...izinler: string[]): void => { for (const i of izinler) if (!izinVar(k, i)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${i})`); };
const hata = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
/** Havuz DATE sütununu "YYYY-AA-GG" metni döndürür (Date gelirse yerel güne çevrilir). */
const gun = (d: Date | string | null): string | null => (d === null ? null : typeof d === "string" ? d.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);

const gunEkle = (t: string, n: number): string => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * İzne aktarılacak aralık (kullanıcı kuralı): başlangıç = hastane yatış tarihi varsa o, yoksa raporun başlangıcı; bitiş = raporda yazan bitiş tarihi;
 * işbaşı = bitişin ertesi günü. Bitiş başlangıçtan önceyse ya da tarih eksikse null.
 */
export function izinAraligi(r: { yatis: string | null; baslama: string | null; bitis: string | null }): { baslangic: string; bitis: string; isbasi: string; gun: number } | null {
  const baslangic = r.yatis ?? r.baslama;
  if (!baslangic || !r.bitis || r.bitis < baslangic) return null;
  return { baslangic, bitis: r.bitis, isbasi: gunEkle(r.bitis, 1), gun: Math.round((Date.parse(r.bitis) - Date.parse(baslangic)) / 86_400_000) + 1 };
}

/** ESKİ kural (PR 27/28: yazan bitişin 1 gün öncesi, aynı gün tek gün): yalnız önceden aktarılmış kayıtları tanımak için. */
export function eskiIzinAraligi(r: { yatis: string | null; baslama: string | null; bitis: string | null }): { baslangic: string; bitis: string } | null {
  const baslangic = r.yatis ?? r.baslama;
  if (!baslangic || !r.bitis || r.bitis < baslangic) return null;
  return { baslangic, bitis: r.bitis === baslangic ? baslangic : gunEkle(r.bitis, -1) };
}

function izinDurumu(r: { yatis: string | null; baslama: string | null; bitis: string | null }, zb: string, zs: string): "GUNCEL" | "ESKI_KURAL" | "ELLE" {
  const y = izinAraligi(r), e = eskiIzinAraligi(r);
  if (y && y.baslangic === zb && y.bitis === zs) return "GUNCEL";
  if (e && e.baslangic === zb && e.bitis === zs) return "ESKI_KURAL";
  return "ELLE";
}

export interface SgkRaporSatiri {
  id: number; tc: string; adSoyad: string | null; takipNo: string; siraNo: number | null; tesisKodu: string | null; bransKodu: string | null; vaka: string | null; raporDurumu: string | null;
  poliklinik: string | null; ekranaDustugu: string | null; yatis: string | null; cikis: string | null; baslama: string | null; bitis: string | null;
  /** Ayakta başlama–bitiş arası gün sayısı (iki uç dahil); tarih eksikse null. */
  gun: number | null; dosya: string; okuma: "METIN" | "OCR";
  /** Personel kartı eşleşmesi (TC ile). Birden çok firmada kayıtlı olabilir. */
  personel: Array<{ id: number; firmaId: number; ad: string }>;
  /** İzne aktarılacak aralık (yatış varsa yatıştan, bitişten 1 gün önce); hesaplanamazsa null. */
  izinBaslangic: string | null; izinBitis: string | null; izinGun: number | null;
  /** Aktarılmışsa İzin & Avans kaydının numarası ve şu anki tarihleri. */
  izinId: number | null; izinKayitBaslangic: string | null; izinKayitBitis: string | null;
  /** Aktarılmış kayıt güncel kurala uyuyor mu: GUNCEL, ESKI_KURAL (bitişi 1 gün eksik aktarılmış, düzeltilebilir), ELLE (elle değiştirilmiş/başka). */
  izinDurum: "GUNCEL" | "ESKI_KURAL" | "ELLE" | null;
}

export type AktarimDurumu = "HAZIR" | "EKLENDI" | "ZATEN" | "ATLANDI" | "HATA" | "DUZELTILECEK" | "DUZELTILDI" | "GUNCEL" | "ELLE" | "KILITLI";
export interface SgkRaporAktarimSatiri { id: number; durum: AktarimDurumu; mesaj: string | null; personel: string | null; baslangic: string | null; bitis: string | null; gun: number | null; eskiBitis?: string | null }
export interface SgkRaporAktarimSonucu { satirlar: SgkRaporAktarimSatiri[]; eklenen: number; atlanan: number }
const idler = z.array(z.number().int().positive()).min(1).max(500);

export const sgkRaporKanallari = {
  /** `sgkrapor:liste(süzgeç?)` → raporlar (en yeni başlangıç önce). */
  async liste(db: Havuz, k: Kimlik, a: unknown[]): Promise<{ satirlar: SgkRaporSatiri[]; kesildi: boolean }> {
    gerekli(k, "sgkrapor.oku", "alan.tc");
    const s0 = suzgec.safeParse(a[0] ?? {});
    if (!s0.success) throw hata("Geçersiz süzgeç");
    const s = s0.data;
    const r = await db.query(
      `SELECT r.*, z.baslangic AS z_bas, z.bitis AS z_bit, COALESCE((SELECT json_agg(json_build_object('id', p.id, 'firmaId', p.firma_id, 'ad', p.ad || ' ' || p.soyad, 'subeAd', sb.ad, 'lokasyonAd', lk.ad) ORDER BY p.id)
                               FROM personel p LEFT JOIN sube sb ON sb.id = p.sube_id LEFT JOIN lokasyon lk ON lk.id = p.lokasyon_id WHERE p.tc_kimlik_no = r.tc_kimlik_no), '[]'::json) AS personel
         FROM sgk_rapor r LEFT JOIN personel_izni z ON z.id = r.izin_id
        WHERE ($1::date IS NULL OR COALESCE(r.ayakta_bitis, r.ayakta_baslama) >= $1) AND ($2::date IS NULL OR r.ayakta_baslama <= $2)
          AND ($3::text IS NULL OR r.tc_kimlik_no LIKE $3 || '%')
          AND ($4::bigint IS NULL OR EXISTS (SELECT 1 FROM personel p WHERE p.tc_kimlik_no = r.tc_kimlik_no AND p.firma_id = $4))
          AND (NOT COALESCE($5::boolean, false) OR NOT EXISTS (SELECT 1 FROM personel p WHERE p.tc_kimlik_no = r.tc_kimlik_no))
          AND ($6::boolean OR EXISTS (SELECT 1 FROM personel p WHERE p.tc_kimlik_no = r.tc_kimlik_no AND p.firma_id = ANY($7::bigint[])))
        ORDER BY r.ayakta_baslama DESC NULLS LAST, r.id DESC LIMIT ${ENCOK_SATIR + 1}`,
      [s.bas ?? null, s.bit ?? null, s.tc ?? null, s.firmaId ?? null, s.eslesmeyen ?? false, k.tumFirmalar, [...k.firmalar]]);
    const satirlar = r.rows.slice(0, ENCOK_SATIR).map((x): SgkRaporSatiri => {
      const b = gun(x.ayakta_baslama), e = gun(x.ayakta_bitis);
      return {
        id: Number(x.id), tc: x.tc_kimlik_no, adSoyad: x.ad_soyad, takipNo: x.takip_no, siraNo: x.sira_no, tesisKodu: x.tesis_kodu, bransKodu: x.brans_kodu, vaka: x.vaka, raporDurumu: x.rapor_durumu,
        poliklinik: gun(x.poliklinik_tarihi), ekranaDustugu: gun(x.ekrana_dustugu_tarih), yatis: gun(x.hastane_yatis), cikis: gun(x.hastane_cikis), baslama: b, bitis: e,
        gun: b && e ? Math.round((Date.parse(e) - Date.parse(b)) / 86_400_000) + 1 : null, dosya: x.dosya_ad, okuma: x.okuma,
        ...(() => { const i = izinAraligi({ yatis: gun(x.hastane_yatis), baslama: b, bitis: e }); return { izinBaslangic: i?.baslangic ?? null, izinBitis: i?.bitis ?? null, izinGun: i?.gun ?? null }; })(),
        izinId: x.izin_id === null ? null : Number(x.izin_id), izinKayitBaslangic: gun(x.z_bas ?? null), izinKayitBitis: gun(x.z_bit ?? null),
        izinDurum: x.izin_id === null || x.z_bas == null ? null : izinDurumu({ yatis: gun(x.hastane_yatis), baslama: b, bitis: e }, gun(x.z_bas)!, gun(x.z_bit)!),
        personel: (x.personel as Array<{ id: number; firmaId: number; ad: string; subeAd?: string | null; lokasyonAd?: string | null }>).filter((p) => k.tumFirmalar || k.firmalar.has(Number(p.firmaId))),
      };
    });
    return { satirlar, kesildi: r.rows.length > ENCOK_SATIR };
  },

  /**
   * `sgkrapor:izneAktar(idler, onizle?)` → seçilen raporları İzin & Avans'a RAPOR izni olarak ekler. `onizle` doğruysa yazmaz, planı döndürür.
   * Kurallar: kişi TC ile bulunur (rapor tarihinde çalışan tek kart olmalı); aralık `izinAraligi`; aynı rapor iki kez aktarılmaz;
   * aynı kişi-tarih için RAPOR izni zaten varsa o kayda bağlanır; çakışan başka izin, kilitli bordro ayı ve yetki hataları satır satır bildirilir.
   * Her izin `kayit:ekle` kurallarından geçer (izin/bordro yetkisi, dönem düzenleme kilidi, denetim izi); eksik dönem kilitleri 423 ile istenir.
   */
  async izneAktar(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<SgkRaporAktarimSonucu> {
    gerekli(k, "sgkrapor.oku", "alan.tc");
    const id = idler.safeParse(a[0]);
    if (!id.success) throw hata("Aktarılacak rapor seçilmedi");
    const onizle = a[1] === true;
    const raporlar = (await db.query(
      `SELECT r.id, r.tc_kimlik_no, r.takip_no, r.sira_no, r.hastane_yatis, r.ayakta_baslama, r.ayakta_bitis, r.izin_id,
              COALESCE((SELECT json_agg(json_build_object('id', p.id, 'firmaId', p.firma_id, 'ad', p.ad || ' ' || p.soyad, 'giris', p.ise_giris, 'cikis', p.isten_cikis) ORDER BY p.id)
                          FROM personel p WHERE p.tc_kimlik_no = r.tc_kimlik_no AND ($2::boolean OR p.firma_id = ANY($3::bigint[]))), '[]'::json) AS personel
         FROM sgk_rapor r WHERE r.id = ANY($1::bigint[]) ORDER BY r.ayakta_baslama, r.id`, [id.data, k.tumFirmalar, [...k.firmalar]])).rows;
    const satirlar: SgkRaporAktarimSatiri[] = [];
    const hazir: Array<{ s: SgkRaporAktarimSatiri; personelId: number; firmaId: number; baslangic: string; bitis: string; isbasi: string; aciklama: string }> = [];
    const bulunan = new Set(raporlar.map((x) => Number(x.id)));
    for (const i of id.data) if (!bulunan.has(i)) satirlar.push({ id: i, durum: "ATLANDI", mesaj: "Rapor bulunamadı ya da yetkiniz yok", personel: null, baslangic: null, bitis: null, gun: null });
    for (const x of raporlar) {
      const s: SgkRaporAktarimSatiri = { id: Number(x.id), durum: "ATLANDI", mesaj: null, personel: null, baslangic: null, bitis: null, gun: null };
      satirlar.push(s);
      const ar = izinAraligi({ yatis: gun(x.hastane_yatis), baslama: gun(x.ayakta_baslama), bitis: gun(x.ayakta_bitis) });
      if (x.izin_id !== null) { s.mesaj = "Bu rapor zaten izne aktarılmış"; continue; }
      if (!ar) { s.mesaj = "Başlangıç ya da bitiş tarihi eksik, ya da bitiş başlangıçtan önce"; continue; }
      s.baslangic = ar.baslangic; s.bitis = ar.bitis; s.gun = ar.gun;
      const adaylar = (x.personel as Array<{ id: number; firmaId: number; ad: string; giris: Date | string; cikis: Date | string | null }>)
        .filter((p) => gun(p.giris)! <= ar.bitis && (p.cikis === null || gun(p.cikis)! >= ar.baslangic));
      if (adaylar.length === 0) { s.mesaj = (x.personel as unknown[]).length ? "Rapor tarihlerinde çalışan personel kartı yok" : "Personel kartı bulunamadı (TC eşleşmedi)"; continue; }
      if (adaylar.length > 1) { s.mesaj = `Birden çok personel kartı eşleşti (${adaylar.map((p) => p.ad).join(", ")}); izni elle ekleyin`; continue; }
      const p = adaylar[0]!;
      s.personel = p.ad;
      const var_ = (await db.query("SELECT id FROM personel_izni WHERE personel_id = $1 AND tur = 'RAPOR' AND kullanim = 'İZİN' AND baslangic = $2 AND bitis = $3 AND id NOT IN (SELECT izin_id FROM sgk_rapor WHERE izin_id IS NOT NULL) LIMIT 1", [p.id, ar.baslangic, ar.bitis])).rows[0];
      if (var_) {
        s.durum = "ZATEN"; s.mesaj = "Aynı tarihli RAPOR izni zaten var; rapora bağlandı";
        if (!onizle) await db.query("UPDATE sgk_rapor SET izin_id = $2 WHERE id = $1 AND izin_id IS NULL", [s.id, var_.id]);
        continue;
      }
      s.durum = "HAZIR";
      hazir.push({ s, personelId: p.id, firmaId: Number(p.firmaId), baslangic: ar.baslangic, bitis: ar.bitis, isbasi: ar.isbasi, aciklama: `SGK raporu ${x.takip_no}${x.sira_no ? `/${x.sira_no}` : ""}` });
    }
    if (!onizle && hazir.length) {
      // Dönem düzenleme kilidi: eksikler tek seferde istenir (istemci alıp çağrıyı yineler)
      const eksik = new Map<string, { firmaId: number; yil: number; ay: number }>();
      for (const h of hazir) for (const [yil, ay] of etkilenenAylar("personel_izni", null, { personel_id: h.personelId, baslangic: h.baslangic, bitis: h.bitis, tur: "RAPOR" })) {
        if (!(await kilitSahibiMi(db, k, h.firmaId, yil, ay))) eksik.set(`${h.firmaId}-${yil}-${ay}`, { firmaId: h.firmaId, yil, ay });
      }
      if (eksik.size) throw new HttpHatasi(423, "donem-kilidi-yok", "Önce dönem düzenleme kilidini alın (başka biri düzenliyor olabilir)", { aylar: [...eksik.values()].map((d) => donemEtiketi(d.yil, d.ay)), kilitler: [...eksik.values()] });
      for (const h of hazir) {
        try {
          const izinId = await kayitKanallari.ekle(db, k, ["personel_izni", { personel_id: h.personelId, tur: "RAPOR", baslangic: h.baslangic, bitis: h.bitis, isbasi: h.isbasi, aciklama: h.aciklama }], ip);
          const g = await db.query("UPDATE sgk_rapor SET izin_id = $2 WHERE id = $1 AND izin_id IS NULL", [h.s.id, izinId]);
          h.s.durum = "EKLENDI"; h.s.mesaj = g.rowCount ? null : "Eklendi (rapor aynı anda başkasınca bağlanmış)";
        } catch (e) {
          if (e instanceof HttpHatasi && e.durum === 423) throw e;
          h.s.durum = "HATA"; h.s.mesaj = e instanceof HttpHatasi ? e.message : "Eklenemedi";
        }
      }
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "sgk_rapor", olay: "SGK_RAPOR_IZNE_AKTAR", yeni: { rapor: id.data.length, eklenen: hazir.filter((h) => h.s.durum === "EKLENDI").length }, ip });
    }
    return { satirlar, eklenen: satirlar.filter((s) => s.durum === "EKLENDI").length, atlanan: satirlar.filter((s) => s.durum === "ATLANDI" || s.durum === "HATA").length };
  },

  /**
   * `sgkrapor:izinDuzelt(idler, onizle?)` → daha önce ESKİ kurala göre (bitiş 1 gün eksik) aktarılmış izinleri yeni kurala getirir.
   * Kendiliğinden çalışmaz: önce listelenir, kullanıcı onaylar. Yalnız kaydı hâlâ eski kuralın ürettiği tarihlerde duran izinler değişir;
   * elle değiştirilmiş izinler (ELLE) ve kilitli bordro ayına dokunanlar (KILITLI) ayrı gösterilir ve DOKUNULMAZ.
   */
  async izinDuzelt(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<SgkRaporAktarimSonucu> {
    gerekli(k, "sgkrapor.oku", "alan.tc");
    const id = idler.safeParse(a[0]);
    if (!id.success) throw hata("Düzeltilecek rapor seçilmedi");
    const onizle = a[1] === true;
    const raporlar = (await db.query(
      `SELECT r.id, r.hastane_yatis, r.ayakta_baslama, r.ayakta_bitis, z.id AS izin, z.personel_id, z.baslangic AS zb, z.bitis AS zs, z.surum AS zsurum, p.firma_id, p.ad || ' ' || p.soyad AS ad
         FROM sgk_rapor r JOIN personel_izni z ON z.id = r.izin_id JOIN personel p ON p.id = z.personel_id
        WHERE r.id = ANY($1::bigint[]) AND ($2::boolean OR p.firma_id = ANY($3::bigint[])) ORDER BY r.ayakta_baslama, r.id`, [id.data, k.tumFirmalar, [...k.firmalar]])).rows;
    const satirlar: SgkRaporAktarimSatiri[] = [];
    const hazir: Array<{ s: SgkRaporAktarimSatiri; izinId: number; surum: number; personelId: number; firmaId: number; baslangic: string; bitis: string; isbasi: string; eskiBas: string; eskiBit: string }> = [];
    for (const x of raporlar) {
      const r = { yatis: gun(x.hastane_yatis), baslama: gun(x.ayakta_baslama), bitis: gun(x.ayakta_bitis) }, zb = gun(x.zb)!, zs = gun(x.zs)!;
      const y = izinAraligi(r);
      const s: SgkRaporAktarimSatiri = { id: Number(x.id), durum: "ELLE", mesaj: null, personel: x.ad, baslangic: y?.baslangic ?? null, bitis: y?.bitis ?? null, gun: y?.gun ?? null, eskiBitis: zs };
      satirlar.push(s);
      const d = izinDurumu(r, zb, zs);
      if (d === "GUNCEL") { s.durum = "GUNCEL"; s.mesaj = "Zaten yeni kurala uygun"; continue; }
      if (d === "ELLE" || !y) { s.mesaj = `İzin kaydı (${zb} – ${zs}) eski kuralın ürettiği tarihlerde değil, elle değiştirilmiş; dokunulmadı`; continue; }
      const kilit = await kilitliAy(db as never, Number(x.personel_id), zb < y.baslangic ? zb : y.baslangic, y.bitis);
      if (kilit) { s.durum = "KILITLI"; s.mesaj = `${kilit} bordrosu kilitli; önce kilidi açın`; continue; }
      s.durum = "DUZELTILECEK";
      hazir.push({ s, izinId: Number(x.izin), surum: Number(x.zsurum), personelId: Number(x.personel_id), firmaId: Number(x.firma_id), baslangic: y.baslangic, bitis: y.bitis, isbasi: y.isbasi, eskiBas: zb, eskiBit: zs });
    }
    if (!onizle && hazir.length) {
      const eksik = new Map<string, { firmaId: number; yil: number; ay: number }>();
      for (const h of hazir) for (const [yil, ay] of etkilenenAylar("personel_izni", { personel_id: h.personelId, baslangic: h.eskiBas, bitis: h.eskiBit, tur: "RAPOR" }, { baslangic: h.baslangic, bitis: h.bitis })) {
        if (!(await kilitSahibiMi(db, k, h.firmaId, yil, ay))) eksik.set(`${h.firmaId}-${yil}-${ay}`, { firmaId: h.firmaId, yil, ay });
      }
      if (eksik.size) throw new HttpHatasi(423, "donem-kilidi-yok", "Önce dönem düzenleme kilidini alın (başka biri düzenliyor olabilir)", { aylar: [...eksik.values()].map((d) => donemEtiketi(d.yil, d.ay)), kilitler: [...eksik.values()] });
      for (const h of hazir) {
        try {
          await kayitKanallari.guncelle(db, k, ["personel_izni", h.izinId, { bitis: h.bitis, isbasi: h.isbasi, gun: izinGunuOner("RAPOR", h.baslangic, h.bitis), surum: h.surum }], ip);
          h.s.durum = "DUZELTILDI"; h.s.mesaj = null;
        } catch (e) {
          if (e instanceof HttpHatasi && e.durum === 423) throw e;
          h.s.durum = e instanceof HttpHatasi && e.kod === "ay-kilitli" ? "KILITLI" : "HATA"; h.s.mesaj = e instanceof HttpHatasi ? e.message : "Güncellenemedi";
        }
      }
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "sgk_rapor", olay: "SGK_RAPOR_IZIN_DUZELT", yeni: { rapor: id.data.length, duzeltilen: hazir.filter((h) => h.s.durum === "DUZELTILDI").length }, ip });
    }
    return { satirlar, eklenen: satirlar.filter((s) => s.durum === "DUZELTILDI").length, atlanan: satirlar.filter((s) => ["ELLE", "KILITLI", "HATA"].includes(s.durum)).length };
  },

  /** `sgkrapor:dosyalar()` → SGK rapor kaynaklarındaki dosyaların okuma durumu (okunamayanlar neden). */
  async dosyalar(db: Havuz, k: Kimlik) {
    gerekli(k, "sgkrapor.oku", "kaynak.oku");
    const r = await db.query(
      `SELECT d.id, d.kaynak_id, v.ad AS kaynak, d.ad, d.okundu, d.okuma_notu, d.rapor_sayisi, v.firma_id FROM veri_kaynagi_dosya d JOIN veri_kaynagi v ON v.id = d.kaynak_id
        WHERE v.hedef = 'sgk_rapor' AND d.mevcut ORDER BY (d.okuma_notu IS NULL), d.degisim_ms DESC LIMIT 500`);
    return r.rows
      .filter((x) => x.firma_id === null || k.tumFirmalar || k.firmalar.has(Number(x.firma_id)))
      .map((x) => ({ id: Number(x.id), kaynakId: Number(x.kaynak_id), kaynak: x.kaynak as string, ad: x.ad as string, okundu: x.okundu ? (x.okundu as Date).toISOString() : null, not: x.okuma_notu as string | null, rapor: Number(x.rapor_sayisi) }));
  },

  /** `sgkrapor:yenidenOku(kaynakId)` → okunamayan dosyaları (OCR sonradan kurulduysa vb.) yeniden dener. Okunmuş dosyalara dokunulmaz. */
  async yenidenOku(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "sgkrapor.oku", "kaynak.oku", "kaynak.isle");
    const id = z.number().int().positive().safeParse(a[0]);
    if (!id.success) throw hata("Geçersiz kaynak");
    const x = (await db.query("SELECT firma_id FROM veri_kaynagi WHERE id = $1 AND hedef = 'sgk_rapor'", [id.data])).rows[0];
    if (!x || !(x.firma_id === null || k.tumFirmalar || k.firmalar.has(Number(x.firma_id)))) throw new HttpHatasi(404, "bulunamadi", "Veri kaynağı bulunamadı");
    const n = (await db.query("UPDATE veri_kaynagi_dosya SET okundu = NULL, okuma_notu = NULL WHERE kaynak_id = $1 AND okuma_notu IS NOT NULL", [id.data])).rowCount ?? 0;
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi", kayitId: id.data, olay: "SGK_RAPOR_YENIDEN_OKU", yeni: { dosya: n }, ip });
    if (n) await kaynakCek(db, id.data);
    return n;
  },
};
