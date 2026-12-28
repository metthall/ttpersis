/**
 * izin / avans kayıt kontrolleri (packages/db izin.ts `izinAvansKontrol` kurallarının PostgreSQL karşılığı):
 * kilitli aya dokunan değişiklik reddedilir (409 ay-kilitli), çakışan izin reddedilir, tarih/ay biçimi doğrulanır.
 * Firma kapsamı kayit.ts'te zaten zorlanır; burada yalnız iş kuralları.
 */
import type { Istemci } from "@bordro/db-pg";
import { iseDonus } from "@bordro/db/belge-saf";
import { izinGunuOner } from "@bordro/db/izin";
import { birlikteOlur } from "@bordro/db/izin-bul";
import { HttpHatasi } from "../kimlik.js";

const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Yıllık izin bakiyesinden düşen günler ($1 personel, $2 tarih, $3 devir tarihi): kullanılan izinler + parası ödenen günler.
 * Ödemede gün yok, ay var: ay başladıysa sayılır, devir tarihinden önce biten ayınki devir bakiyesinin içindedir.
 */
export const DUSEN_YILLIK_SQL = `SELECT coalesce(sum(gun), 0)::float8 AS g, coalesce(sum(gun) FILTER (WHERE kullanim = 'ÖDEME'), 0)::float8 AS odenen
  FROM personel_izni WHERE personel_id = $1 AND tur = 'YILLIK' AND (
    (kullanim = 'İZİN' AND baslangic <= $2::date AND baslangic > $3::date)
    OR (kullanim = 'ÖDEME' AND (odeme_donemi || '-01')::date <= $2::date AND ((odeme_donemi || '-01')::date + interval '1 month' - interval '1 day')::date > $3::date))`;

/**
 * DUSEN_YILLIK_SQL'in toplu hâli: her personelin kendi devir tarihiyle tek sorguda ($1 personel id dizisi,
 * $2 tarih, $3 aynı sırada devir tarihi dizisi; devir yoksa "0001-01-01"). Koşullar tek kişilik sorguyla aynıdır.
 */
export const DUSEN_YILLIK_TOPLU_SQL = `SELECT x.pid AS personel_id, coalesce(sum(i.gun), 0)::float8 AS g, coalesce(sum(i.gun) FILTER (WHERE i.kullanim = 'ÖDEME'), 0)::float8 AS odenen
  FROM unnest($1::bigint[], $3::date[]) AS x(pid, devir)
  JOIN personel_izni i ON i.personel_id = x.pid AND i.tur = 'YILLIK' AND (
    (i.kullanim = 'İZİN' AND i.baslangic <= $2::date AND i.baslangic > x.devir)
    OR (i.kullanim = 'ÖDEME' AND (i.odeme_donemi || '-01')::date <= $2::date AND ((i.odeme_donemi || '-01')::date + interval '1 month' - interval '1 day')::date > x.devir))
  GROUP BY x.pid`;

const iki = (n: number) => String(n).padStart(2, "0");

export const tarihMetni = (v: unknown): string => {
  if (v instanceof Date) return `${v.getFullYear()}-${iki(v.getMonth() + 1)}-${iki(v.getDate())}`;
  return String(v ?? "").slice(0, 10);
};

export async function kilitliAy(q: Istemci, personelId: number, bas: string, son: string): Promise<string | null> {
  const r = await q.query<{ yil: number; ay: number }>(
    `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN personel p ON p.firma_id = s.firma_id
      WHERE p.id = $1 AND d.durum = 'KİLİTLİ' AND (d.yil * 100 + d.ay) BETWEEN $2 AND $3 LIMIT 1`,
    [personelId, Number(bas.slice(0, 4)) * 100 + Number(bas.slice(5, 7)), Number(son.slice(0, 4)) * 100 + Number(son.slice(5, 7))]);
  const x = r.rows[0];
  return x ? `${x.ay}/${x.yil}` : null;
}

/**
 * `eski`: mevcut satır (ekleme: null). `yeni`: değişiklik (silme: null). Dönüş: kayda eklenecek türetilmiş alanlar (izin günü önerisi).
 */
export async function izinAvansKontrol(
  q: Istemci, tablo: "personel_izni" | "avans", eski: Record<string, unknown> | null, yeni: Record<string, unknown> | null,
): Promise<Record<string, unknown>> {
  const birlesik: Record<string, unknown> = { ...(eski ?? {}), ...(yeni ?? {}) };
  const personelId = Number(birlesik.personel_id);
  if (eski && yeni && "personel_id" in yeni && Number(yeni.personel_id) !== Number(eski.personel_id)) {
    throw new HttpHatasi(422, "personel-degistirilemez", "Kaydın personeli değiştirilemez; silip yeniden ekleyin");
  }
  const araliklar: Array<[string, string]> = [];
  const ek: Record<string, unknown> = {};
  if (tablo === "personel_izni") {
    const odeme = birlesik.kullanim === "ÖDEME";
    if (yeni && odeme) {
      if (birlesik.tur !== "YILLIK") throw new HttpHatasi(422, "gecersiz-kullanim", "Ödeme yalnız yıllık izinde seçilebilir");
      if (!DONEM.test(String(birlesik.odeme_donemi ?? ""))) throw new HttpHatasi(422, "gecersiz-donem", "Ödeme ayı gerekli (YYYY-AA)");
      if (!(Number(birlesik.gun) > 0)) throw new HttpHatasi(422, "gecersiz-gun", "Ödenen gün sayısı sıfırdan büyük olmalı");
      for (const a of ["baslangic", "bitis", "isbasi"]) {
        if (yeni[a] != null) throw new HttpHatasi(422, "gecersiz-tarih", "Ödemede izin tarihi girilmez");
        ek[a] = null;
      }
    } else if (yeni) {
      if (yeni.odeme_donemi != null) throw new HttpHatasi(422, "gecersiz-donem", "Ödeme ayı yalnız ödemede girilir");
      if (eski?.odeme_donemi != null) ek.odeme_donemi = null;
    }
    // Ödeme hiçbir bordro ayının gününe dokunmaz: kilitli ay denetimi yalnız gerçek izin için
    for (const r of [eski, yeni ? birlesik : null]) if (r && r.kullanim !== "ÖDEME") araliklar.push([tarihMetni(r.baslangic), tarihMetni(r.bitis)]);
    if (yeni && !odeme) {
      const b = tarihMetni(birlesik.baslangic), s = tarihMetni(birlesik.bitis);
      if (!TARIH.test(b) || !TARIH.test(s)) throw new HttpHatasi(422, "gecersiz-tarih", "İzin başlangıç ve bitiş tarihi gerekli");
      if (s < b) throw new HttpHatasi(422, "gecersiz-tarih", "Bitiş tarihi başlangıçtan önce olamaz");
      const c = (await q.query<{ baslangic: string; bitis: string; tur: string; puantajdan: boolean }>(
        `SELECT to_char(baslangic,'YYYY-MM-DD') baslangic, to_char(bitis,'YYYY-MM-DD') bitis, tur, puantajdan FROM personel_izni
          WHERE personel_id = $1 AND baslangic <= $3::date AND bitis >= $2::date AND id <> $4`, [personelId, b, s, Number(eski?.id ?? 0)])).rows
        .find((x) => !birlikteOlur(x, { tur: String(birlesik.tur), baslangic: b, bitis: s, puantajdan: birlesik.puantajdan === true }));
      if (c) throw new HttpHatasi(409, "izin-cakismasi", `Bu tarihlerde başka bir izin var (${c.tur} ${c.baslangic} – ${c.bitis})`);
      const bitisDegisti = !eski || eski.bitis == null || tarihMetni(eski.bitis) !== s;
      if (birlesik.isbasi != null && (yeni.isbasi !== undefined || !bitisDegisti)) {
        const i = tarihMetni(birlesik.isbasi);
        if (!TARIH.test(i) || i < s) throw new HttpHatasi(422, "gecersiz-tarih", "İşbaşı tarihi izin bitişinden önce olamaz");
      } else if (yeni.isbasi === undefined && bitisDegisti) ek.isbasi = iseDonus(s);
      if (!eski && (yeni.gun === undefined || yeni.gun === null)) ek.gun = izinGunuOner(String(birlesik.tur), b, s);
    }
  } else {
    for (const r of [eski, yeni ? birlesik : null]) if (r) araliklar.push([`${String(r.kesinti_donemi)}-01`, `${String(r.kesinti_donemi)}-01`]);
    if (yeni && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(birlesik.kesinti_donemi ?? ""))) throw new HttpHatasi(422, "gecersiz-donem", "Kesinti ayı geçersiz (YYYY-AA)");
  }
  for (const [b, s] of araliklar) {
    const k = await kilitliAy(q, personelId, b, s);
    if (k) throw new HttpHatasi(409, "ay-kilitli", `${k} bordrosu kilitli; bu aya düşen ${tablo === "avans" ? "avans" : "izin"} değiştirilemez (önce kilidi açın).`);
  }
  return ek;
}

/** icra_dosyasi kayıt kuralları (packages/db icra.ts `icraDosyasiKontrol` ile aynı). */
export async function icraDosyasiKontrol(q: Istemci, eski: Record<string, unknown> | null, yeni: Record<string, unknown> | null): Promise<void> {
  if (!yeni) return;
  const y: Record<string, unknown> = { ...(eski ?? {}), ...yeni };
  if (eski && Number(eski.personel_id) !== Number(y.personel_id)) throw new HttpHatasi(422, "personel-degistirilemez", "Dosyanın personeli değiştirilemez");
  const oran = Number(y.oran ?? "0.25");
  if (!(oran > 0 && oran <= 1)) throw new HttpHatasi(422, "gecersiz-oran", "Kesinti oranı 0 ile 1 arasında olmalı (ör. 0,25 = 1/4)");
  if (y.tur === "NAFAKA" && !(Number(y.aylik_tutar_kurus) > 0)) throw new HttpHatasi(422, "nafaka-tutar-yok", "Nafaka dosyasında aylık tutar gerekli");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(y.baslangic ?? ""))) throw new HttpHatasi(422, "gecersiz-donem", "Başlangıç ayı geçersiz (YYYY-AA)");
  if (y.bitis != null && y.bitis !== "" && String(y.bitis) < String(y.baslangic)) throw new HttpHatasi(422, "gecersiz-donem", "Bitiş ayı başlangıçtan önce olamaz");
  void q;
}

/** Kaydın (eski ve yeni haliyle) dokunduğu bordro ayları: dönem düzenleme kilidi bu aylar için aranır. */
export function etkilenenAylar(tablo: "personel_izni" | "avans", eski: Record<string, unknown> | null, yeni: Record<string, unknown> | null): Array<[number, number]> {
  const birlesik: Record<string, unknown> = { ...(eski ?? {}), ...(yeni ?? {}) };
  const aylar = new Set<string>();
  const ekle = (yil: number, ay: number) => { if (Number.isSafeInteger(yil) && ay >= 1 && ay <= 12) aylar.add(`${yil}-${ay}`); };
  const aralik = (b: string, s: string) => {
    let y = Number(b.slice(0, 4)), a = Number(b.slice(5, 7));
    const ys = Number(s.slice(0, 4)), as = Number(s.slice(5, 7));
    for (let i = 0; i < 36 && (y < ys || (y === ys && a <= as)); i++) { ekle(y, a); a++; if (a > 12) { a = 1; y++; } }
  };
  for (const r of [eski, yeni ? birlesik : null]) {
    if (!r || r.kullanim === "ÖDEME") continue;
    if (tablo === "personel_izni") aralik(tarihMetni(r.baslangic), tarihMetni(r.bitis));
    else ekle(Number(String(r.kesinti_donemi).slice(0, 4)), Number(String(r.kesinti_donemi).slice(5, 7)));
  }
  return [...aylar].map((x) => x.split("-").map(Number) as [number, number]);
}
