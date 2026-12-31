/**
 * Kişi Kartı kanalları (`kisi:liste|tcAra|kaydet|sil|istihdamlar`) — packages/db/src/kisi.ts ile aynı kurallar:
 * TC algoritma kontrolü, 0–6 yaş çocuk ≤ çocuk, kişi durumu (aktif istihdam → AKTİF, yoksa PASİF; KARA_LİSTE korunur),
 * kişi alanları bağlı personel kayıtlarına yansır. Sunucuda ek olarak: rol izni, firma kapsamı (firma kısıtlı kullanıcı
 * yalnız kendi firmalarında istihdamı olan kişileri görür), alan izni (TC / IBAN / ücret) ve denetim izi.
 * AÇIK: özlük belgeleri (`kisi:ozlukListe|ozlukEkle`) — belge tablosu PostgreSQL şemasında henüz yok.
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { yasakKolonlarGlobal } from "./kayit.js";
import { HttpHatasi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";

export const KISI_ALANLARI = [
  "tc_kimlik_no", "ad", "soyad", "sicil_no", "sgk_sicil_no", "cinsiyet", "dogum_tarihi", "dogum_yeri",
  "baba_adi", "ana_adi", "ogrenim", "telefon", "eposta", "adres",
  "evli", "cocuk_sayisi", "cocuk_0_6_sayisi", "banka_adi", "banka_sube_kodu", "banka_hesap_no", "iban",
] as const;
const TC_ALANLARI = ["tc_kimlik_no", "sgk_sicil_no"], IBAN_ALANLARI = ["iban", "banka_adi", "banka_sube_kodu", "banka_hesap_no"];

/** 11 haneli TC kimlik numarası algoritma kontrolü (packages/db/src/kisi.ts ile aynı). */
export function tcGecerli(tc: string): boolean {
  const s = tc.replace(/\s/g, "");
  if (!/^[1-9]\d{10}$/.test(s)) return false;
  const d = s.split("").map(Number);
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const cift = d[1]! + d[3]! + d[5]! + d[7]!;
  return ((tek * 7 - cift) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}
export const tcTemizle = (tc: unknown) => String(tc ?? "").replace(/\D/g, "");

const KISI_OZET = `SELECT k.*,
  (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1)))::int AS aktif_personel_sayisi,
  (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1)))::int AS toplam_personel_sayisi,
  (SELECT string_agg(DISTINCT f.kod, ',') FROM personel p JOIN firma f ON f.id = p.firma_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1))) AS aktif_firmalar,
  (SELECT string_agg(DISTINCT sb.ad, ',') FROM personel p JOIN sube sb ON sb.id = p.sube_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1))) AS aktif_subeler,
  (SELECT string_agg(DISTINCT lk.ad, ',') FROM personel p JOIN lokasyon lk ON lk.id = p.lokasyon_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1))) AS aktif_lokasyonlar,
  0 AS belge_sayisi,
  (SELECT to_char(make_date(d.yil, d.ay, 1), 'YYYY-MM') FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN personel p ON p.id = b.personel_id
     WHERE p.kisi_id = k.id AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) ORDER BY d.yil DESC, d.ay DESC LIMIT 1) AS son_bordro_donemi
FROM kisi k WHERE ($1::bigint[] IS NULL OR EXISTS (SELECT 1 FROM personel p WHERE p.kisi_id = k.id AND p.firma_id = ANY($1)))`;

function disa(satir: Record<string, unknown>, k: Kimlik): Record<string, unknown> {
  const s: Record<string, unknown> = { ...satir };
  if (typeof s.evli === "boolean") s.evli = s.evli ? 1 : 0;
  for (const a of ["olusturma", "guncelleme"]) if (s[a] instanceof Date) s[a] = (s[a] as Date).toISOString();
  if (!izinVar(k, "alan.tc")) for (const a of TC_ALANLARI) if (a in s) s[a] = null;
  if (!izinVar(k, "alan.iban")) for (const a of IBAN_ALANLARI) if (a in s) s[a] = null;
  for (const a of yasakKolonlarGlobal(k)) if (a in s) s[a] = null; // sağlık/iletişim/notlar/doğum/aile/BES (kolon adına göre)
  return s;
}

function yetki(k: Kimlik, izin: string): void {
  if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
}
const tamsayi = (v: unknown, ad: string): number => {
  const r = z.number().int().positive().safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz ${ad}`);
  return r.data;
};

/** Kişinin kapsamda (firma süzgecinde) görünür olup olmadığı; yoksa 404 (varlık sızdırılmaz). */
export async function kapsamdaMi(q: Istemci | Havuz, k: Kimlik, kisiId: number): Promise<boolean> {
  const f = firmaSuzgeci(k);
  if (f === null) return !!(await q.query("SELECT 1 FROM kisi WHERE id = $1", [kisiId])).rows.length;
  return !!(await q.query("SELECT 1 FROM personel WHERE kisi_id = $1 AND firma_id = ANY($2::bigint[]) LIMIT 1", [kisiId, f])).rows.length;
}

export async function durumSenkronize(q: Istemci, kullanici: string, ip: string | null, kisiId: number): Promise<void> {
  const kisi = (await q.query<{ durum: string }>("SELECT durum FROM kisi WHERE id = $1", [kisiId])).rows[0];
  if (!kisi || kisi.durum === "KARA_LİSTE") return;
  const aktif = !!(await q.query("SELECT 1 FROM personel WHERE kisi_id = $1 AND isten_cikis IS NULL LIMIT 1", [kisiId])).rows.length;
  const hedef = aktif ? "AKTİF" : "PASİF";
  if (kisi.durum !== hedef) {
    await q.query("UPDATE kisi SET durum = $1, guncelleme = now() WHERE id = $2", [hedef, kisiId]);
    await denetimYaz(q, { kullanici, tablo: "kisi", kayitId: kisiId, islem: "GÜNCELLE", eski: { durum: kisi.durum }, yeni: { durum: hedef }, ip });
  }
}


/** Kişi kartı yazımı (işlem içinde): `kisi:kaydet` ve `personel:iseGiris` ortak kullanır. Alan izinleri çağıran kimliğe göre zaten denetlenmiş olmalı. */
export async function kisiKaydetTx(q: Istemci, k: Kimlik, ip: string | null, veri: Record<string, string | number | boolean | null>, id?: number): Promise<number> {
  const mevcut = id ? (await q.query<Record<string, unknown>>("SELECT * FROM kisi WHERE id = $1 FOR UPDATE", [id])).rows[0] : undefined;
  if (id && (!mevcut || !(await kapsamdaMi(q, k, id)))) throw new HttpHatasi(404, "bulunamadi", "Kişi kartı bulunamadı");
  if (!mevcut && !izinVar(k, "alan.tc.degistir")) throw new HttpHatasi(403, "alan-izni-yok", "Kişi kartı açmak için TC izni (alan.tc) gerekli");

  const temizTc = veri.tc_kimlik_no !== undefined ? tcTemizle(veri.tc_kimlik_no) : String(mevcut?.tc_kimlik_no ?? "");
  if (!temizTc || !tcGecerli(temizTc)) throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli bir 11 haneli TC kimlik no girin");
  const ad = String(veri.ad !== undefined ? veri.ad : (mevcut?.ad ?? "")).trim();
  const soyad = String(veri.soyad !== undefined ? veri.soyad : (mevcut?.soyad ?? "")).trim();
  if (!ad || !soyad) throw new HttpHatasi(422, "gecersiz-girdi", "Ad ve soyad zorunlu");
  const cocuk = Number(veri.cocuk_sayisi ?? mevcut?.cocuk_sayisi ?? 0), cocuk06 = Number(veri.cocuk_0_6_sayisi ?? mevcut?.cocuk_0_6_sayisi ?? 0);
  if (!Number.isInteger(cocuk) || !Number.isInteger(cocuk06) || cocuk < 0 || cocuk06 < 0) throw new HttpHatasi(422, "gecersiz-girdi", "Çocuk sayıları geçersiz");
  if (cocuk06 > cocuk) throw new HttpHatasi(422, "gecersiz-girdi", "0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");

  const yeni: Record<string, unknown> = {};
  for (const alan of KISI_ALANLARI) if (alan in veri) yeni[alan] = alan === "evli" ? (veri[alan] === true || veri[alan] === 1 || veri[alan] === "1") : (veri[alan] ?? null);
  Object.assign(yeni, { tc_kimlik_no: temizTc, ad, soyad });
  if ("kan_grubu" in veri) yeni.kan_grubu = String(veri.kan_grubu ?? "").trim() || null;
  if ("notlar" in veri) yeni.notlar = veri.notlar ?? null;
  if ("kara_liste_nedeni" in veri) yeni.kara_liste_nedeni = String(veri.kara_liste_nedeni ?? "").trim() || null;
  const karaListe = veri.durum === "KARA_LİSTE";
  if (karaListe) yeni.durum = "KARA_LİSTE";
  else if (mevcut && mevcut.durum === "KARA_LİSTE" && veri.durum !== undefined) { yeni.durum = "PASİF"; if (!("kara_liste_nedeni" in veri)) yeni.kara_liste_nedeni = null; }

  try {
    if (!mevcut) {
      if (!karaListe) yeni.durum = "PASİF";
      const kol = Object.keys(yeni);
      const kisiId = Number((await q.query<{ id: number }>(
        `INSERT INTO kisi (${kol.join(", ")}) VALUES (${kol.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, kol.map((c) => yeni[c]))).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kisi", kayitId: kisiId, islem: "EKLE", yeni, ip });
      if (!karaListe) await durumSenkronize(q, k.kullaniciAdi, ip, kisiId);
      return kisiId;
    }
    const degisiklik: Record<string, unknown> = {};
    for (const [c, v] of Object.entries(yeni)) {
      const eski = mevcut[c] ?? null;
      const ayni = eski instanceof Date ? eski.toISOString().slice(0, 10) === v : String(eski) === String(v ?? null) || (eski === null && v === null);
      if (!ayni) degisiklik[c] = v;
    }
    const kol = Object.keys(degisiklik);
    if (kol.length) {
      await q.query(`UPDATE kisi SET ${kol.map((c, i) => `${c} = $${i + 1}`).join(", ")}, guncelleme = now() WHERE id = $${kol.length + 1}`, [...kol.map((c) => degisiklik[c]), mevcut.id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kisi", kayitId: Number(mevcut.id), islem: "GÜNCELLE", eski: Object.fromEntries(kol.map((c) => [c, mevcut[c] ?? null])), yeni: degisiklik, ip });
      const yans = kol.filter((c) => (KISI_ALANLARI as readonly string[]).includes(c));
      if (yans.length) await q.query(`UPDATE personel SET ${yans.map((c, i) => `${c} = $${i + 1}`).join(", ")}, guncelleme = now() WHERE kisi_id = $${yans.length + 1}`, [...yans.map((c) => degisiklik[c]), mevcut.id]);
    }
    if (!karaListe) await durumSenkronize(q, k.kullaniciAdi, ip, Number(mevcut.id));
    return Number(mevcut.id);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "tekrar-kayit", "Bu TC kimlik no ile başka bir kişi kartı zaten var");
    throw e;
  }
}

const veriSema = z.record(z.string().max(64), z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()]));

export const kisiKanallari = {
  async liste(db: Havuz, k: Kimlik) {
    yetki(k, "personel.oku");
    const r = await db.query(`${KISI_OZET} ORDER BY k.ad COLLATE "tr-TR-x-icu", k.soyad COLLATE "tr-TR-x-icu", k.id`, [firmaSuzgeci(k)]);
    return r.rows.map((x) => disa(x, k));
  },

  async tcAra(db: Havuz, k: Kimlik, a: unknown[]) {
    yetki(k, "personel.oku"); yetki(k, "alan.tc");
    const tcG = z.string().max(40).safeParse(a[0] ?? "");
    if (!tcG.success) throw new HttpHatasi(422, "gecersiz-girdi", "TC geçersiz");
    const tc = tcTemizle(tcG.data);
    if (!tc) return null;
    const kisi = (await db.query(`${KISI_OZET} AND k.tc_kimlik_no = $2`, [firmaSuzgeci(k), tc])).rows[0];
    if (!kisi) return null;
    return { kisi: disa(kisi, k), istihdamlar: await kisiKanallari.istihdamlar(db, k, [Number(kisi.id)]) };
  },

  async istihdamlar(db: Havuz, k: Kimlik, a: unknown[]) {
    yetki(k, "personel.oku");
    const kisiId = tamsayi(a[0], "kişi");
    if (!(await kapsamdaMi(db, k, kisiId))) throw new HttpHatasi(404, "bulunamadi", "Kişi bulunamadı");
    const r = await db.query(
      `SELECT p.id, p.bordro_no, p.sicil_no, p.sgk_sicil_no, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan,
              p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
              p.lokasyon_id, CASE WHEN l.id IS NOT NULL THEN l.ad ELSE NULL END AS lokasyon_ad,
              p.ise_giris, p.isten_cikis, p.cikis_nedeni, p.gorev, p.departman, p.ucret_kurus, p.tahakkuk_sekli, p.grup
         FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
        WHERE p.kisi_id = $1 AND ($2::bigint[] IS NULL OR p.firma_id = ANY($2))
        ORDER BY (p.isten_cikis IS NULL) DESC, p.ise_giris DESC, p.id DESC`, [kisiId, firmaSuzgeci(k)]);
    return r.rows.map((x) => {
      const s: Record<string, unknown> = { ...x };
      if (!izinVar(k, "alan.ucret")) s.ucret_kurus = null;
      if (!izinVar(k, "alan.tc")) s.sgk_sicil_no = null;
      return s;
    });
  },

  async kaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    yetki(k, "personel.yaz");
    const ham = veriSema.safeParse(a[0] ?? {});
    if (!ham.success) throw new HttpHatasi(422, "gecersiz-girdi", "Kişi bilgileri geçersiz");
    const veri = ham.data as Record<string, string | number | boolean | null>;
    const bilinmeyen = Object.keys(veri).filter((x) => !(KISI_ALANLARI as readonly string[]).includes(x) && !["kan_grubu", "notlar", "kara_liste_nedeni", "durum"].includes(x));
    if (bilinmeyen.length) throw new HttpHatasi(422, "gecersiz-girdi", `Bilinmeyen alan: ${bilinmeyen[0]}`);
    const id = a[1] === undefined || a[1] === null ? undefined : tamsayi(a[1], "kişi");
    // alan izinleri: TC/IBAN alanına yazmak için ilgili alan izni gerekir
    if ((TC_ALANLARI.some((x) => x in veri)) && !izinVar(k, "alan.tc.degistir")) throw new HttpHatasi(403, "alan-izni-yok", "TC / SGK sicil alanı için izniniz yok (alan.tc)");
    if ((IBAN_ALANLARI.some((x) => x in veri)) && !izinVar(k, "alan.iban.degistir")) throw new HttpHatasi(403, "alan-izni-yok", "IBAN / banka alanı için izniniz yok (alan.iban)");
    return islem(db, (q) => kisiKaydetTx(q, k, ip, veri, id));
  },

  async sil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    yetki(k, "personel.yaz");
    const id = tamsayi(a[0], "kişi");
    await islem(db, async (q) => {
      if (!(await kapsamdaMi(q, k, id))) throw new HttpHatasi(404, "bulunamadi", "Kişi bulunamadı");
      const bagli = Number((await q.query<{ n: string }>("SELECT count(*) n FROM personel WHERE kisi_id = $1", [id])).rows[0]!.n);
      if (bagli > 0) throw new HttpHatasi(409, "bagli-kayit", "Bu kişiye bağlı personel/bordro kaydı var; önce onları kaldırın.");
      const eski = (await q.query("SELECT * FROM kisi WHERE id = $1", [id])).rows[0];
      await q.query("DELETE FROM kisi WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kisi", kayitId: id, islem: "SİL", eski, ip });
    });
  },
};
