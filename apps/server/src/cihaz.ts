/**
 * Cihaz onayı: açıkken tanınmayan tarayıcı, giriş sayfası ve bütün API uçları dahil hiçbir şeye ulaşamaz; yalnız kod gösteren istek sayfasını görür.
 * Yönetici onaylayınca o tarayıcı HttpOnly çerezdeki rastgele anahtarla tanınır (tabloda yalnız özeti durur). IP adresine bakılmaz; değişmesi sorun değildir.
 * Sunucu bilgisayarın kendisi her zaman girer: kimse kilitli kalmasın. Bunun için gerçek bağlantı adresine bakılır, istek başlıklarına değil.
 * Onay kullanıcı adı ve parolanın yerine geçmez; onların önünde ek bir kapıdır. Sınır tarayıcı başınadır: çerez silinirse yeniden onay gerekir.
 */
import { randomBytes, randomInt } from "node:crypto";
import type { Havuz, Sorgulayici } from "@bordro/db-pg";
import { islem } from "@bordro/db-pg";
import { denetimYaz } from "./denetim.js";
import { HttpHatasi } from "./kimlik.js";
import { sha256 } from "./kimlik-servisi.js";

export const CIHAZ_AYARI = "access.device_approval";
/**
 * Süre, tarayıcıların kabul ettiği en uzun süredir (400 gün); her sayfa açılışında yenilenir. SameSite=Lax: Strict olsaydı başka sayfadaki bağlantıdan
 * ya da Google dönüşünden gelen onaylı bilgisayar tanınmazdı. Bu çerez tek başına hiçbir işlem yetkisi vermez.
 */
export const cihazCerezi = {
  ad: "tt_cihaz",
  yaz: (anahtar: string, https: boolean): string => `tt_cihaz=${anahtar}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${400 * 24 * 3600}${https ? "; Secure" : ""}`,
};
const YENILEME_MS = 30_000, GORULME_MS = 10 * 60_000;
const BEKLEME_SAAT = 24, IP_BASINA = 5, TOPLAM_BEKLEYEN = 50;
/** Karıştırılan harf ve rakamlar (0/O, 1/I/L) yok. */
const KOD_HARFLERI = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const duz = (ip: string | null | undefined): string => (ip ?? "").replace(/^::ffff:/i, "");
/** Yerel döngü ya da bilgisayarın kendi ağ adresi (bağlantının iki ucu aynı adrestir). */
export function sunucununKendisi(uzak: string | null | undefined, yerel: string | null | undefined): boolean {
  const u = duz(uzak);
  return u !== "" && (u === "::1" || u.startsWith("127.") || u === duz(yerel));
}

export const cihazAdi = (v: unknown): string => {
  const ad = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (!ad || ad.length > 60) throw new HttpHatasi(422, "gecersiz-ad", "Bilgisayar için en çok 60 karakterlik bir ad yazın");
  return ad;
};
const yeniAnahtar = (): string => randomBytes(32).toString("base64url");
const yeniKod = (): string => Array.from({ length: 6 }, () => KOD_HARFLERI[randomInt(KOD_HARFLERI.length)]).join("");

export async function sinirAcikMi(q: Sorgulayici): Promise<boolean> {
  const v = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [CIHAZ_AYARI])).rows[0]?.deger;
  return v !== undefined && v !== "0"; // beklenmeyen değer açık sayılır: sessizce herkese açılmasın
}

/** İstek kapısı. Durum bellekte tutulur, 30 saniyede bir ve her değişiklikte tazelenir. */
export class CihazKapisi {
  /** null: ayar henüz okunamadı; o sırada yalnız sunucu bilgisayarı girer. */
  #acik: boolean | null = null;
  #onayli = new Map<string, number>();
  #gorulme = new Map<number, number>();
  #sira = 0;
  #zaman: NodeJS.Timeout | null = null;

  async yenile(q: Sorgulayici): Promise<void> {
    const sira = ++this.#sira;
    const acik = await sinirAcikMi(q);
    const r = await q.query<{ id: number; anahtar_ozeti: string }>("SELECT id, anahtar_ozeti FROM cihaz WHERE durum = 'ONAYLI'");
    if (sira !== this.#sira) return; // daha yeni bir okuma başladı
    this.#acik = acik;
    this.#onayli = new Map(r.rows.map((x) => [x.anahtar_ozeti, Number(x.id)]));
  }
  /** Dinlemeye başlamadan önce okur. Sonra okunamazsa son bilinen durum geçerlidir. */
  async baslat(q: Sorgulayici): Promise<void> {
    const oku = (): Promise<void> => this.yenile(q).catch(() => { /* veritabanı kapalı: sağlık ucu bildirir */ });
    await oku();
    this.#zaman = setInterval(() => void oku(), YENILEME_MS);
    this.#zaman.unref();
  }
  durdur(): void { if (this.#zaman) clearInterval(this.#zaman); this.#zaman = null; }

  cihazId(anahtar: string | null | undefined): number | null { return anahtar ? this.#onayli.get(sha256(anahtar)) ?? null : null; }
  gecer(kendisi: boolean, cihazId: number | null): boolean { return kendisi || this.#acik === false || (this.#acik === true && cihazId !== null); }

  /** Son görülme en çok 10 dakikada bir yazılır. */
  goruldu(q: Sorgulayici, id: number, ip: string | null): void {
    const simdi = Date.now();
    if (simdi - (this.#gorulme.get(id) ?? 0) < GORULME_MS) return;
    this.#gorulme.set(id, simdi);
    void q.query("UPDATE cihaz SET son_gorulme = now(), ip = $2 WHERE id = $1", [id, duz(ip)]).catch(() => { /* yalnız bilgi */ });
  }
}

export type CihazDurumu = { durum: "yok" } | { durum: "bekliyor"; kod: string; ad: string } | { durum: "onayli" };
export async function cihazDurumu(q: Sorgulayici, anahtar: string | null | undefined): Promise<CihazDurumu> {
  if (!anahtar) return { durum: "yok" };
  const r = (await q.query<{ ad: string; kod: string | null; durum: string }>(
    `SELECT ad, kod, durum FROM cihaz WHERE anahtar_ozeti = $1 AND (durum = 'ONAYLI' OR istek_zamani > now() - make_interval(hours => $2))`, [sha256(anahtar), BEKLEME_SAAT])).rows[0];
  if (!r) return { durum: "yok" };
  return r.durum === "ONAYLI" ? { durum: "onayli" } : { durum: "bekliyor", kod: r.kod!, ad: r.ad };
}

/** Tanınmayan tarayıcının onay isteği. Oturum gerektirmez; bu yüzden sayısı sınırlıdır. */
export async function onayIste(havuz: Havuz, ad: string, ip: string | null, ajan: string | null): Promise<{ anahtar: string; kod: string }> {
  const anahtar = yeniAnahtar();
  return islem(havuz, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext('cihaz.istek'))");
    await q.query("DELETE FROM cihaz WHERE durum = 'BEKLIYOR' AND istek_zamani <= now() - make_interval(hours => $1)", [BEKLEME_SAAT]);
    const s = (await q.query<{ toplam: number; ayni: number }>("SELECT count(*)::int AS toplam, count(*) FILTER (WHERE ip = $1)::int AS ayni FROM cihaz WHERE durum = 'BEKLIYOR'", [duz(ip)])).rows[0]!;
    if (s.toplam >= TOPLAM_BEKLEYEN || s.ayni >= IP_BASINA) throw new HttpHatasi(429, "cok-fazla-istek", "Onay bekleyen çok fazla istek var. Yöneticinize haber verin.");
    for (;;) {
      const kod = yeniKod();
      const r = await q.query("INSERT INTO cihaz (ad, anahtar_ozeti, kod, ip, ajan) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (kod) DO NOTHING RETURNING id", [ad, sha256(anahtar), kod, duz(ip), ajan?.slice(0, 200) ?? null]);
      if (r.rowCount) return { anahtar, kod };
    }
  });
}

export async function cihazOnayla(havuz: Havuz, hedef: { id: number } | { kod: string }, yapan: string, ip: string | null, ad?: string): Promise<{ id: number; ad: string }> {
  return islem(havuz, async (q) => {
    const r = await q.query<{ id: number; ad: string; ip: string | null }>(
      `UPDATE cihaz SET durum = 'ONAYLI', kod = NULL, onay_zamani = now(), onaylayan = $2, ad = COALESCE($3, ad)
        WHERE ${"id" in hedef ? "id" : "kod"} = $1 AND durum = 'BEKLIYOR' AND istek_zamani > now() - make_interval(hours => $4) RETURNING id, ad, ip`,
      ["id" in hedef ? hedef.id : hedef.kod, yapan, ad ?? null, BEKLEME_SAAT]);
    const c = r.rows[0];
    if (!c) throw new HttpHatasi(404, "bulunamadi", "Bekleyen istek bulunamadı; süresi dolmuş ya da zaten sonuçlanmış olabilir");
    await denetimYaz(q, { kullanici: yapan, tablo: "cihaz", kayitId: Number(c.id), islem: "GÜNCELLE", olay: "CIHAZ_ONAYLANDI", yeni: { ad: c.ad, ip: c.ip }, ip });
    return { id: Number(c.id), ad: c.ad };
  });
}

/** Onaylı cihazı kaldırır (açık oturumları da kapanır) ya da bekleyen isteği reddeder. */
export async function cihazKaldir(havuz: Havuz, id: number, yapan: string, ip: string | null): Promise<void> {
  await islem(havuz, async (q) => {
    await q.query("UPDATE oturum SET sonlandirma = now(), sonlandiran = $2 WHERE cihaz_id = $1 AND sonlandirma IS NULL", [id, yapan]);
    const c = (await q.query<{ ad: string; ip: string | null; durum: string }>("DELETE FROM cihaz WHERE id = $1 RETURNING ad, ip, durum", [id])).rows[0];
    if (!c) throw new HttpHatasi(404, "bulunamadi", "Cihaz bulunamadı; listeyi yenileyin");
    await denetimYaz(q, { kullanici: yapan, tablo: "cihaz", kayitId: id, islem: "SİL", olay: c.durum === "ONAYLI" ? "CIHAZ_KALDIRILDI" : "CIHAZ_REDDEDILDI", eski: { ad: c.ad, ip: c.ip }, ip });
  });
}

/**
 * Cihaz onayını açar ya da kapatır. `buCihaz` verilirse (açan kişinin tarayıcısı henüz onaylı değilse) aynı işlemde onaylanır ve çerez anahtarı döner:
 * açan kişi kilitlenmez.
 */
export async function sinirAyarla(havuz: Havuz, acik: boolean, yapan: string, ip: string | null, buCihaz?: { ad: string; ajan: string | null; oturumId: number }): Promise<string | null> {
  return islem(havuz, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext('cihaz.sinir'))");
    let anahtar: string | null = null;
    if (acik && buCihaz) {
      anahtar = yeniAnahtar();
      const id = Number((await q.query<{ id: number }>(
        "INSERT INTO cihaz (ad, anahtar_ozeti, durum, ip, ajan, onay_zamani, onaylayan, son_gorulme) VALUES ($1,$2,'ONAYLI',$3,$4,now(),$5,now()) RETURNING id",
        [buCihaz.ad, sha256(anahtar), duz(ip), buCihaz.ajan?.slice(0, 200) ?? null, yapan])).rows[0]!.id);
      await q.query("UPDATE oturum SET cihaz_id = $2 WHERE id = $1", [buCihaz.oturumId, id]);
      await denetimYaz(q, { kullanici: yapan, tablo: "cihaz", kayitId: id, islem: "EKLE", olay: "CIHAZ_ONAYLANDI", yeni: { ad: buCihaz.ad, ip: duz(ip) }, ip });
    }
    if (await sinirAcikMi(q) !== acik) {
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [CIHAZ_AYARI, acik ? "1" : "0"]);
      await denetimYaz(q, { kullanici: yapan, tablo: "ayar", islem: "GÜNCELLE", olay: "CIHAZ_ONAYI_DEGISTI", eski: { acik: !acik }, yeni: { acik }, ip });
    }
    return anahtar;
  });
}

export interface CihazSatiri { id: number; ad: string; kod: string | null; ip: string | null; ajan: string | null; istek: Date; onay: Date | null; onaylayan: string | null; sonGorulme: Date | null; durum: "BEKLIYOR" | "ONAYLI" }
export async function cihazListesi(q: Sorgulayici): Promise<CihazSatiri[]> {
  return (await q.query<CihazSatiri>(
    `SELECT id::int AS id, ad, kod, ip, ajan, istek_zamani AS istek, onay_zamani AS onay, onaylayan, son_gorulme AS "sonGorulme", durum FROM cihaz
      WHERE durum = 'ONAYLI' OR istek_zamani > now() - make_interval(hours => $1) ORDER BY durum, ad, id`, [BEKLEME_SAAT])).rows;
}
