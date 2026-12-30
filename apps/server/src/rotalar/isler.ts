/**
 * Yönetim sayfası > İşler: sunucunun kendiliğinden yaptığı işler, veri kaynaklarının son durumu ve çıktı kuyruğu. YALNIZ OKUR
 * ("Şimdi yedek al" düğmesi programdaki `uygulama:yedekAl` kanalını kullanır). Dosya adı, klasör yolu ve bağlantı adresi dönmez; hatalar temizlenir.
 * Veri kaynakları ve çıktılar yalnız kişinin yetkili olduğu firmalardan gösterilir.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import { yedekAyari } from "../calisma-ayari.js";
import { metinTemizle } from "../gunluk.js";
import { jsonYanit } from "../http.js";
import { firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import type { Rota } from "../sunucu.js";
import { SUREC_ACILIS } from "../izleme.js";
import { sonrakiSaat, yedekUyarilari } from "../yedek-plan.js";
import { driveDurumuOku, yedekDurumuOku } from "../yedek-zamanlayici.js";
import { kilitVar } from "./sunucu-durum.js";

export type IsDurumu = "iyi" | "dikkat" | "kotu" | "suruyor" | "bekliyor" | "kapali";
export interface ZamanliIs { kod: string; ad: string; siklik: string; durum: IsDurumu; son: Date | string | null; sonraki: Date | null; not: string | null }

/** Kullanıcıya gösterilecek hata: yol, adres, parola, e-posta, IP silinir. */
export const hataTemizle = (m: unknown): string | null => (typeof m === "string" && m.trim() ? metinTemizle(m.replace(/\bhttps?:\/\/[^\s"']+/gi, "…")).slice(0, 300) : null);
export const zamanlayiciAcik = (env: NodeJS.ProcessEnv = process.env): boolean => env.TT_KAYNAK_ZAMANLAYICI !== "0";
export const yedekAcikMi = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env.TT_BACKUP_DIR?.trim() && env.TT_BACKUP_PASSWORD && env.TT_YEDEK_ZAMANLAYICI !== "0");

export interface KaynakDurumu { id: number; ad: string; tur: string; siklikDk: number; aktif: boolean; durum: "BEKLIYOR" | "BAGLI" | "HATA"; sonDeneme: Date | null; sonBasari: Date | null; hata: string | null }
/** Programdaki Veri Kaynakları ekranıyla aynı görünürlük: firmasız kaynak herkese, firmaya bağlı olan yalnız o firmaya yetkiliye. */
export async function kaynakDurumlari(q: Sorgulayici, k: Kimlik): Promise<KaynakDurumu[]> {
  if (!izinVar(k, "kaynak.oku")) return [];
  return (await q.query<KaynakDurumu>(
    `SELECT id::int AS id, ad, tur, siklik_dk AS "siklikDk", aktif, durum, son_deneme AS "sonDeneme", son_basari AS "sonBasari", CASE WHEN durum = 'HATA' THEN baglanti_hatasi END AS hata
       FROM veri_kaynagi WHERE $1::bigint[] IS NULL OR firma_id IS NULL OR firma_id = ANY($1) ORDER BY aktif DESC, durum = 'HATA' DESC, lower(ad)`, [firmaSuzgeci(k)])).rows
    .map((r) => ({ ...r, hata: hataTemizle(r.hata) }));
}

export async function zamanliIsler(q: Sorgulayici, simdi: Date): Promise<ZamanliIs[]> {
  const klasor = process.env.TT_BACKUP_DIR?.trim() || null, acik = yedekAcikMi();
  const ayar = await yedekAyari(q);
  const y = klasor ? yedekDurumuOku(klasor) : null, d = klasor ? driveDurumuOku(klasor) : null;
  // Durum dosyası "tamam" dese de zamanı gelen yedek alınmamış olabilir (Sunucu bölümüyle aynı kural). İkinci kopya Drive satırında gösterilir.
  const eski = acik && y ? yedekUyarilari({ ...y, kopyaVar: undefined }, simdi, SUREC_ACILIS, { graceDk: Number(process.env.TT_YEDEK_UYARI_BEKLEME_DK ?? 20), saatler: ayar.saatler })[0] ?? null : null;
  const suruyor = klasor ? kilitVar(klasor) : false;
  const vk = (await q.query<{ adet: number; son: Date | null }>("SELECT count(*) FILTER (WHERE aktif AND siklik_dk > 0)::int AS adet, max(son_deneme) AS son FROM veri_kaynagi")).rows[0]!;
  const olcum = (await q.query<{ son: Date | null }>("SELECT max(zaman) AS son FROM metrics")).rows[0]!.son;
  const olcumTaze = olcum !== null && simdi.getTime() - olcum.getTime() < 3 * 60_000;
  const driveTaze = Boolean(d?.sonBasari && simdi.getTime() - new Date(d.sonBasari).getTime() <= 48 * 3_600_000);
  return [
    {
      kod: "yedek", ad: "Yedek alma", siklik: `Her gün ${ayar.saat.deger}`,
      durum: suruyor ? "suruyor" : !acik ? "kapali" : !y ? "bekliyor" : y.tamam === false ? "kotu" : eski ? "dikkat" : "iyi",
      son: y?.zaman ?? null, sonraki: acik ? sonrakiSaat(simdi, ayar.saatler) : null,
      not: !acik ? "Açmak için sunucuda ttpersis menüsü, 9 > 10" : y?.tamam === false ? hataTemizle(y.hata) ?? "Son yedek tamamlanamadı" : eski,
    },
    {
      kod: "drive", ad: "Yedeği Google Drive'a kopyalama", siklik: "30 dakikada bir, sunucudaki Windows oturumu açıkken",
      durum: !d ? "kapali" : !d.sonBasari ? (d.tamam === false ? "kotu" : "bekliyor") : driveTaze ? "iyi" : "dikkat",
      son: d?.zaman || null, sonraki: null,
      not: !d ? "Açmak için sunucuda ttpersis menüsü, 9 > 11" : d.tamam === false ? hataTemizle(d.hata) : null,
    },
    {
      kod: "kaynak", ad: "Veri kaynaklarını okuma", siklik: "Her kaynağın kendi sıklığında",
      durum: !zamanlayiciAcik() ? "kapali" : vk.adet === 0 ? "bekliyor" : "iyi",
      son: vk.son, sonraki: null, not: vk.adet ? `${vk.adet} kaynak kendiliğinden okunuyor` : "Kendiliğinden okunan kaynak yok",
    },
    { kod: "olcum", ad: "Sunucu ölçümü", siklik: "Dakikada bir", durum: olcumTaze ? "iyi" : olcum ? "dikkat" : "bekliyor", son: olcum, sonraki: null, not: olcumTaze || !olcum ? null : "3 dakikadır ölçüm yazılmadı" },
  ];
}

export const islerRotasi: Rota = {
  yontem: "GET", desen: "/api/isler", izin: "kullanici.yonet",
  async yurut(c) {
    const k = c.kimlik!, firmalar = firmaSuzgeci(k);
    const sayilar = (await c.db.query(
      `SELECT count(*) FILTER (WHERE durum = 'BEKLIYOR')::int AS bekleyen, count(*) FILTER (WHERE durum = 'CALISIYOR')::int AS calisan,
              count(*) FILTER (WHERE durum = 'TAMAM' AND bitis > now() - interval '24 hours')::int AS tamam, count(*) FILTER (WHERE durum = 'HATA' AND bitis > now() - interval '24 hours')::int AS hatali
         FROM cikti_isi WHERE $1::bigint[] IS NULL OR firma_id = ANY($1)`, [firmalar])).rows[0];
    // Sürenler ve son 7 günün hataları: tamamlananlar yalnız sayılır.
    const ciktilar = (await c.db.query<{ hata: string | null }>(
      `SELECT i.id::int AS id, i.tur, i.bicim, i.durum, i.hata, i.olusturma, i.bitis, k.kullanici_adi AS kullanici
         FROM cikti_isi i JOIN kullanici k ON k.id = i.kullanici_id
        WHERE ($1::bigint[] IS NULL OR i.firma_id = ANY($1)) AND (i.durum IN ('BEKLIYOR', 'CALISIYOR') OR (i.durum = 'HATA' AND i.olusturma > now() - interval '7 days'))
        ORDER BY i.durum = 'HATA', i.id DESC LIMIT 100`, [firmalar])).rows.map((r) => ({ ...r, hata: hataTemizle(r.hata) }));
    jsonYanit(c.yanit, 200, {
      zamanli: await zamanliIsler(c.db, new Date()),
      yedekAlabilir: izinVar(k, "yedek.yonet") && Boolean(process.env.TT_BACKUP_DIR?.trim() && process.env.TT_BACKUP_PASSWORD),
      kaynaklar: await kaynakDurumlari(c.db, k), ciktiSayilari: sayilar, ciktilar,
    });
  },
};
