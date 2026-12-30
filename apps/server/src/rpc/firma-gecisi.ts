/**
 * Firma (ya da SGK işyeri) geçişi: aynı kişinin önceki kartı ile yeni kartını bağlayan salt okunur bilgi ve yıllık izin devri.
 * Şema değişmez; "önceki kart" aynı Kişi Kartına bağlı, yeni kartın işe girişinden önce (ya da o gün) kapanmış en son karttır.
 *
 * İzin devri kuralı (Metin Halaç, 26.12.2026): kıdem/hizmet tarihi yeni kartta eski tarihle devam ediyorsa hak ediş o tarihten sayılır;
 * önceki kartlarda hizmet tarihinden sonra kullanılan yıllık izinler ve parası ödenen günler (`personel_izni`, `ÖDEME`) yeni kartın
 * bakiyesinden düşer. Çıkışta izin ücreti ödenmişse ödeme kaydındaki günler düşüldüğü için eski dönem kapanmış olur; ödenmemişse yalnız
 * kullanılanlar düştüğünden kalan bakiye yeni karta devreder. Ödenip ödenmediği anlaşılamıyorsa tahmin yürütülmez: gün sayısı
 * yalnız kayıtlı kullanımdan alınır ve `belirsiz` mesajıyla kullanıcıya sordurulur.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import type { GecisBilgisi, GecisKartOzeti } from "@bordro/db/tipler";
import { yasi, yildonumu, yillikIzinHakki } from "@bordro/db/izin";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { DUSEN_YILLIK_SQL } from "./izin-avans.js";

type KartOzeti = GecisKartOzeti;

interface KartSatiri {
  id: number; firma_id: number; firma_kod: string; firma_unvan: string; sube_ad: string | null;
  ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null;
}
const KART_SQL = `SELECT p.id, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan, s.ad AS sube_ad,
    to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(p.isten_cikis,'YYYY-MM-DD') AS isten_cikis, p.cikis_nedeni
  FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id`;
const ozet = (r: KartSatiri): KartOzeti => ({
  id: Number(r.id), firmaId: Number(r.firma_id), firmaKod: r.firma_kod, firmaAd: r.firma_unvan, subeAd: r.sube_ad,
  iseGiris: r.ise_giris, istenCikis: r.isten_cikis, cikisNedeni: r.cikis_nedeni,
});

export async function gecisBilgisi(q: Sorgulayici, personelId: number): Promise<GecisBilgisi> {
  const c = (await q.query<{ kisi_id: number | null; firma_id: number; ise_giris: string; isten_cikis: string | null; kidem: string | null; hizmet: string | null }>(
    `SELECT kisi_id, firma_id, to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis,
            to_char(kidem_baslangic,'YYYY-MM-DD') AS kidem, to_char(hizmet_tarihi,'YYYY-MM-DD') AS hizmet FROM personel WHERE id = $1`, [personelId])).rows[0];
  if (!c) return { onceki: null, kidemDevam: false, hizmetDevam: false, ciftKartlar: [] };
  const bos: GecisBilgisi = { onceki: null, kidemDevam: !!c.kidem && c.kidem < c.ise_giris, hizmetDevam: (c.hizmet || c.kidem || c.ise_giris) < c.ise_giris, ciftKartlar: [] };
  if (c.kisi_id == null) return bos;
  const onceki = (await q.query<KartSatiri>(
    `${KART_SQL} WHERE p.kisi_id = $1 AND p.id <> $2 AND p.isten_cikis IS NOT NULL AND p.isten_cikis <= $3::date
      ORDER BY p.isten_cikis DESC, p.id DESC LIMIT 1`, [c.kisi_id, personelId, c.ise_giris])).rows[0];
  const cift = (await q.query<KartSatiri>(
    `${KART_SQL} WHERE p.kisi_id = $1 AND p.id <> $2 AND p.firma_id <> $3
        AND p.ise_giris <= coalesce($5::date, 'infinity'::date) AND $4::date <= coalesce(p.isten_cikis, 'infinity'::date)
      ORDER BY p.ise_giris, p.id`, [c.kisi_id, personelId, c.firma_id, c.ise_giris, c.isten_cikis])).rows;
  return { ...bos, onceki: onceki ? { ...ozet(onceki), ayniFirma: Number(onceki.firma_id) === Number(c.firma_id) } : null, ciftKartlar: cift.map(ozet) };
}

// ── Yıllık izin devri ──────────────────────────────────────────────────

export interface OncekiKullanim {
  /** Önceki kartlarda hizmet tarihinden sonra kullanılan izin + parası ödenen gün (yeni kartın bakiyesinden düşer) */
  gun: number;
  /** `gun` içinde parası ödenen gün */
  odenen: number;
  /** Kullanıcıya sorulması gereken durumlar (tahmin yürütülmedi) */
  belirsiz: string[];
}

const gunOnce = (t: string): string => { const d = new Date(`${t}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const izinUcretiMi = (ad: string): boolean => ad.toLocaleLowerCase("tr").replace(/\s+/g, " ").includes("izin ücret");

function hakGun(bas: string, tarih: string, devirT: string | null, dogum: string | null): number {
  let hak = 0;
  for (let n = 1; yildonumu(bas, n) <= tarih; n++) {
    const yd = yildonumu(bas, n);
    if (devirT && yd <= devirT) continue;
    hak += yillikIzinHakki(n, yasi(dogum, yd));
  }
  return hak;
}

/**
 * Her kart için önceki (kapanmış) kartlardan düşecek yıllık izin gününü hesaplar.
 * `kartlar[].bas`: kartın yıllık izin hesabı başlangıcı (hizmet → kıdem → işe giriş), `devirT`: açılış bakiyesi tarihi.
 */
export async function oncekiKartlarinIzni(q: Sorgulayici, kartlar: ReadonlyArray<{ id: number; bas: string; devirT: string | null }>, tarih: string): Promise<Map<number, OncekiKullanim>> {
  const sonuc = new Map<number, OncekiKullanim>();
  if (!kartlar.length) return sonuc;
  const kart = new Map(kartlar.map((k) => [k.id, k]));
  const cift = (await q.query<{ cid: number; oid: number; firma_kod: string; ise_giris: string; isten_cikis: string; dogum: string | null; bas: string; devir_t: string | null; devir_gun: number }>(
    `SELECT c.id AS cid, o.id AS oid, f.kod AS firma_kod, to_char(o.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(o.isten_cikis,'YYYY-MM-DD') AS isten_cikis,
            to_char(o.dogum_tarihi,'YYYY-MM-DD') AS dogum,
            to_char(coalesce(o.hizmet_tarihi, o.kidem_baslangic, o.ise_giris),'YYYY-MM-DD') AS bas,
            to_char(o.yillik_izin_devir_tarihi,'YYYY-MM-DD') AS devir_t, o.yillik_izin_devir_gun::float8 AS devir_gun
       FROM personel c JOIN personel o ON o.kisi_id = c.kisi_id AND o.id <> c.id AND o.isten_cikis IS NOT NULL AND o.isten_cikis <= c.ise_giris
       JOIN firma f ON f.id = o.firma_id
      WHERE c.id = ANY($1::bigint[]) AND c.kisi_id IS NOT NULL ORDER BY c.id, o.isten_cikis`, [kartlar.map((k) => k.id)])).rows;
  for (const r of cift) {
    const c = kart.get(Number(r.cid))!;
    // hak ediş c.bas tarihinden başlar; ondan önceki kullanım yeni kartın bakiyesini etkilemez
    if (r.isten_cikis < c.bas) continue;
    const alt = [c.devirT, gunOnce(c.bas)].filter((x): x is string => !!x).sort().at(-1)!;
    const d = (await q.query<{ g: number; odenen: number }>(DUSEN_YILLIK_SQL, [Number(r.oid), tarih, alt])).rows[0] ?? { g: 0, odenen: 0 };
    const kul = Number(d.g), odenen = Number(d.odenen);
    const x = sonuc.get(Number(r.cid)) ?? { gun: 0, odenen: 0, belirsiz: [] };
    x.gun += kul; x.odenen += odenen;
    if (odenen === 0) {
      // Parası ödenmiş gün kaydı yok: çıkış ayında izin ücreti ödenmiş mi?
      const cikisAyi = r.isten_cikis.slice(0, 7);
      const kayit = (await q.query<{ izin_kurus: string }>("SELECT (CASE WHEN bordroya_yaz THEN izin_kurus ELSE 0 END)::text AS izin_kurus FROM cikis_kaydi WHERE personel_id = $1", [Number(r.oid)])).rows[0];
      const satirlar = (await q.query<{ od: Record<string, number> | null; kalem: string[] | null }>(
        `SELECT b.girdi->'puantaj'->'odemeler' AS od,
                (SELECT array_agg(k->>'ad') FROM jsonb_array_elements(coalesce(b.sonuc->'kalemler','[]'::jsonb)) k) AS kalem
           FROM bordro_satiri b JOIN bordro_donemi dn ON dn.id = b.donem_id
          WHERE b.personel_id = $1 AND dn.puantaj_no = 1 AND dn.yil = $2 AND dn.ay = $3`, [Number(r.oid), Number(cikisAyi.slice(0, 4)), Number(cikisAyi.slice(5, 7))])).rows;
      const bordroVar = satirlar.length > 0 || !!kayit;
      const odendi = Number(kayit?.izin_kurus ?? 0) > 0
        || satirlar.some((s) => Object.entries(s.od ?? {}).some(([ad, t]) => izinUcretiMi(ad) && Number(t) > 0) || (s.kalem ?? []).some((ad) => izinUcretiMi(ad)));
      if (odendi) {
        x.belirsiz.push(`${r.firma_kod} kartında çıkış ayında (${cikisAyi}) izin ücreti ödenmiş görünüyor ama ödenen gün izin kaydında yok. Bakiye yanlış olabilir; İzin & Avans'ta o karta "Ödeme" kaydı ekleyin.`);
      } else if (!bordroVar) {
        const kalan = r.devir_gun && r.devir_t && r.devir_t <= r.isten_cikis ? Number(r.devir_gun) : 0;
        const bakiye = kalan + hakGun(r.bas, r.isten_cikis, r.devir_t, r.dogum) - kul;
        if (bakiye > 0) x.belirsiz.push(`${r.firma_kod} kartının çıkış ayı (${cikisAyi}) bordrosu programda yok; ${bakiye} gün kalan iznin ödenip ödenmediği bilinmiyor. Şimdilik devredildi sayıldı; ödendiyse o karta "Ödeme" kaydı ekleyin.`);
      }
    }
    sonuc.set(Number(r.cid), x);
  }
  return sonuc;
}

// ── Kanal ──────────────────────────────────────────────────────────────

/** `personel:gecis(personelId)`: kartın geçiş bilgisi (okuma izni + firma erişimi gerekir; başka firmadaki kartın adı yalnız erişimi olana gösterilir). */
export async function personelGecisKanali(db: Sorgulayici, k: Kimlik, a: unknown[]): Promise<GecisBilgisi> {
  const personelId = Number(a[0]);
  if (!Number.isSafeInteger(personelId) || personelId <= 0) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz personel");
  const p = (await db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0];
  // başka firmaya ait kayıt ile olmayan kayıt ayırt edilemez
  if (!p || !firmaErisimi(k, Number(p.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  const g = await gecisBilgisi(db, personelId);
  const gorur = (x: GecisKartOzeti) => firmaErisimi(k, x.firmaId);
  return { ...g, onceki: g.onceki && gorur(g.onceki) ? g.onceki : null, ciftKartlar: g.ciftKartlar.filter(gorur) };
}
